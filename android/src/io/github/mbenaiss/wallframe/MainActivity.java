package io.github.mbenaiss.wallframe;

import android.app.Activity;
import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.net.http.SslError;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.SslErrorHandler;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;

import java.io.ByteArrayOutputStream;

/**
 * Home-screen kiosk for the wall frame. Kiosk shell adapted from wesbos/photo-frame-dashboard.
 * - Asks for the server address once (SetupScreen), then shows that server's dashboard.
 * - The WallframeKiosk bridge gives the page the microphone, volume, light sensor and brightness.
 * - Two fingers held still for 1.5 s opens Android settings (Wi-Fi, etc.).
 * - Remote debugging only with: am start -n io.github.mbenaiss.wallframe/.MainActivity --ez debug true
 */
public class MainActivity extends Activity {
  static final String TAG = "Wallframe";
  static final String PREFS = "wallframe";
  static final String PREF_ORIGIN = "origin";
  static final int FAILURES_BEFORE_BUTTON = 3;
  static final long EXIT_HOLD_MS = 1500;
  static final float EXIT_SLOP_PX = 60;
  static final long RETRY_MS = 10000;
  static final long SIGN_IN_MS = 600000;

  private FrameLayout root;
  private WebView web;
  private Button changeServer;
  private SetupScreen setup;
  private volatile String origin;
  private int failures;
  private boolean loading;
  private boolean pageFailed;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private volatile String currentUrl = "";
  private final int[] exitIds = new int[2];
  private final float[] exitX = new float[2];
  private final float[] exitY = new float[2];
  private boolean exitArmed;

  private final Runnable openSettings = new Runnable() {
    @Override
    public void run() {
      exitArmed = false;
      Intent i = new Intent(Settings.ACTION_SETTINGS);
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      startActivity(i);
    }
  };

  private final Runnable reload = new Runnable() {
    @Override
    public void run() { load(); }
  };

  private void load() {
    handler.removeCallbacks(reload);
    loading = true;
    pageFailed = false;
    web.loadUrl(origin + "/");
  }

  // Wi-Fi is often not up yet at boot: keep retrying, and offer to fix the address if that lasts.
  private void loadFailed(CharSequence reason) {
    if (setup != null) return;
    Log.w(TAG, "load failed: " + reason);
    pageFailed = true;
    if (++failures >= FAILURES_BEFORE_BUTTON) changeServer.setVisibility(View.VISIBLE);
    handler.removeCallbacks(reload);
    handler.postDelayed(reload, RETRY_MS);
  }

  private void loadSucceeded() {
    failures = 0;
    changeServer.setVisibility(View.GONE);
    handler.removeCallbacks(reload);
  }

  private void showSetup() {
    if (setup != null) return;
    handler.removeCallbacks(reload);
    if (recording) stopRecording();
    currentUrl = "";
    web.loadUrl("about:blank");
    changeServer.setVisibility(View.GONE);
    setup = new SetupScreen(this, origin, new SetupScreen.Listener() {
      @Override
      public void onAddress(String address) {
        origin = address;
        prefs().edit().putString(PREF_ORIGIN, address).apply();
        closeSetup();
      }

      @Override
      public void onCancel() { closeSetup(); }
    });
    root.addView(setup);
  }

  private void closeSetup() {
    setup.close();
    root.removeView(setup);
    setup = null;
    failures = 0;
    load();
  }

  private SharedPreferences prefs() { return getSharedPreferences(PREFS, MODE_PRIVATE); }

  public class Bridge {
    @JavascriptInterface
    public void openSetup() {
      if (!trusted()) return;
      handler.post(new Runnable() {
        @Override
        public void run() { showSetup(); }
      });
    }

    @JavascriptInterface
    public String appVersion() {
      try {
        return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
      } catch (PackageManager.NameNotFoundException e) {
        return "";
      }
    }

    @JavascriptInterface
    public boolean startListening() { return trusted() && startRecording(); }

    @JavascriptInterface
    public String stopListening() { return trusted() ? stopRecording() : ""; }

    @JavascriptInterface
    public boolean isListening() { return recording; }

    @JavascriptInterface
    public float micLevel() { return level; }

    @JavascriptInterface
    public int volume() { return audio().getStreamVolume(AudioManager.STREAM_MUSIC); }

    @JavascriptInterface
    public int maxVolume() { return audio().getStreamMaxVolume(AudioManager.STREAM_MUSIC); }

    @JavascriptInterface
    public void setVolume(int v) {
      if (!trusted()) return;
      audio().setStreamVolume(AudioManager.STREAM_MUSIC, Math.max(0, Math.min(maxVolume(), v)), 0);
    }

    @JavascriptInterface
    public float lux() { return lux; }

    @JavascriptInterface
    public void setBrightness(final float level) {
      handler.post(new Runnable() {
        @Override
        public void run() {
          WindowManager.LayoutParams lp = getWindow().getAttributes();
          lp.screenBrightness = level < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : Math.max(0.02f, Math.min(1f, level));
          getWindow().setAttributes(lp);
        }
      });
    }
  }

  // ------------------------------------------------------------ microphone (voice search)
  // WebView refuses getUserMedia on a plain-http page, so the kiosk records natively and hands
  // the page a 16 kHz mono WAV that it sends to a speech-to-text API.
  static final int RATE = 16000;
  static final int MAX_SECONDS = 12;
  private AudioRecord recorder;
  private Thread recThread;
  private final ByteArrayOutputStream pcm = new ByteArrayOutputStream();
  private volatile boolean recording;
  private volatile float level;
  private volatile float peak;

  private boolean startRecording() {
    if (recording) return true;
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      // Asked on first use; the page gets false now and works on the next try.
      handler.post(new Runnable() {
        @Override
        public void run() { requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, 0); }
      });
      return false;
    }
    int min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
    recorder = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(min, RATE) * 2);
    if (recorder.getState() != AudioRecord.STATE_INITIALIZED) {
      recorder.release();
      recorder = null;
      return false;
    }
    synchronized (pcm) { pcm.reset(); }
    peak = 0;
    recording = true;
    recorder.startRecording();
    recThread = new Thread(new Runnable() {
      @Override
      public void run() {
        short[] buf = new short[RATE / 10];
        byte[] out = new byte[buf.length * 2];
        while (recording) {
          int n = recorder.read(buf, 0, buf.length);
          if (n <= 0) continue;
          double sum = 0;
          for (int i = 0; i < n; i++) {
            sum += (double) buf[i] * buf[i];
            out[2 * i] = (byte) (buf[i] & 0xff);
            out[2 * i + 1] = (byte) ((buf[i] >> 8) & 0xff);
          }
          level = (float) Math.min(1.0, Math.sqrt(sum / n) / 8000.0);
          if (level > peak) peak = level;
          synchronized (pcm) {
            pcm.write(out, 0, n * 2);
            if (pcm.size() >= RATE * 2 * MAX_SECONDS) recording = false;
          }
        }
      }
    });
    recThread.start();
    return true;
  }

  private String stopRecording() {
    recording = false;
    try { if (recThread != null) recThread.join(1000); } catch (InterruptedException ignored) { }
    if (recorder != null) {
      try { recorder.stop(); } catch (IllegalStateException ignored) { }
      recorder.release();
      recorder = null;
    }
    level = 0;
    byte[] data;
    synchronized (pcm) { data = pcm.toByteArray(); }
    Log.i(TAG, "mic: " + data.length / 2 + " samples, peak level " + peak);
    return Base64.encodeToString(wav(data), Base64.NO_WRAP);
  }

  private static byte[] wav(byte[] data) {
    ByteArrayOutputStream o = new ByteArrayOutputStream(data.length + 44);
    int byteRate = RATE * 2;
    writeStr(o, "RIFF"); writeInt(o, 36 + data.length); writeStr(o, "WAVE");
    writeStr(o, "fmt "); writeInt(o, 16); writeShort(o, 1); writeShort(o, 1);
    writeInt(o, RATE); writeInt(o, byteRate); writeShort(o, 2); writeShort(o, 16);
    writeStr(o, "data"); writeInt(o, data.length);
    o.write(data, 0, data.length);
    return o.toByteArray();
  }
  private static void writeStr(ByteArrayOutputStream o, String s) { for (int i = 0; i < s.length(); i++) o.write(s.charAt(i)); }
  private static void writeInt(ByteArrayOutputStream o, int v) { for (int i = 0; i < 4; i++) o.write((v >> (8 * i)) & 0xff); }
  private static void writeShort(ByteArrayOutputStream o, int v) { o.write(v & 0xff); o.write((v >> 8) & 0xff); }

  // ------------------------------------------------------------ settings helpers
  private AudioManager audio() { return (AudioManager) getSystemService(AUDIO_SERVICE); }

  private volatile float lux = -1;
  private final SensorEventListener luxListener = new SensorEventListener() {
    @Override
    public void onSensorChanged(SensorEvent e) { lux = e.values[0]; }

    @Override
    public void onAccuracyChanged(Sensor s, int a) { }
  };

  private boolean trusted() { return ServerAddress.sameOrigin(currentUrl, origin); }

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    boolean debug = getIntent() != null && getIntent().getBooleanExtra("debug", false);
    WebView.setWebContentsDebuggingEnabled(debug);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);

    web = new WebView(this);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setUseWideViewPort(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    web.addJavascriptInterface(new Bridge(), "WallframeKiosk");
    web.setWebViewClient(new WebViewClient() {
      @Override
      public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { currentUrl = url == null ? "" : url; }

      @Override
      public void onPageFinished(WebView view, String url) {
        if (!ServerAddress.sameOrigin(url, origin)) return;
        loading = false;
        if (!pageFailed) loadSucceeded();
      }

      @Override
      public boolean shouldOverrideUrlLoading(WebView view, String url) {
        // Stay on the dashboard: anything off-origin is ignored rather than opened, except the sign-in page of Home
        // Assistant, which comes back by itself.
        if (ServerAddress.sameOrigin(url, origin)) return false;
        if (!ServerAddress.isSignIn(url, origin)) return true;
        // A sign-in left there must not keep the frame away from the dashboard.
        handler.postDelayed(reload, SIGN_IN_MS);
        return false;
      }

      @Override
      public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
        if (req.isForMainFrame()) loadFailed(err.getDescription());
      }

      @Override
      public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse response) {
        if (req.isForMainFrame()) loadFailed("HTTP " + response.getStatusCode());
      }

      @Override
      public void onReceivedSslError(WebView view, SslErrorHandler sslHandler, SslError error) {
        sslHandler.cancel();
        if (loading && ServerAddress.sameOrigin(error.getUrl(), origin)) loadFailed("certificate refused");
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onConsoleMessage(ConsoleMessage m) {
        if (m.messageLevel() != ConsoleMessage.MessageLevel.LOG) {
          Log.w(TAG, "console " + m.messageLevel() + ": " + m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
        }
        return true;
      }
    });

    changeServer = new Button(this);
    changeServer.setText(SetupScreen.tr("Change the server address", "Changer l’adresse du serveur"));
    changeServer.setAllCaps(false);
    changeServer.setTextSize(18);
    changeServer.setVisibility(View.GONE);
    changeServer.setOnClickListener(new View.OnClickListener() {
      @Override
      public void onClick(View v) { showSetup(); }
    });
    FrameLayout.LayoutParams bottom = new FrameLayout.LayoutParams(
        FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
    bottom.bottomMargin = Math.round(32 * getResources().getDisplayMetrics().density);

    root = new FrameLayout(this);
    root.addView(web);
    root.addView(changeServer, bottom);
    setContentView(root);

    origin = prefs().getString(PREF_ORIGIN, null);
    if (origin == null) showSetup();
    else load();
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    if (intent != null && intent.getBooleanExtra("reload", false) && setup == null) load();
  }

  @Override
  public boolean dispatchTouchEvent(MotionEvent e) {
    switch (e.getActionMasked()) {
      case MotionEvent.ACTION_POINTER_DOWN:
        if (e.getPointerCount() == 2) {
          for (int i = 0; i < 2; i++) {
            exitIds[i] = e.getPointerId(i);
            exitX[i] = e.getX(i);
            exitY[i] = e.getY(i);
          }
          exitArmed = true;
          handler.removeCallbacks(openSettings);
          handler.postDelayed(openSettings, EXIT_HOLD_MS);
        } else {
          cancelExit();
        }
        break;
      case MotionEvent.ACTION_MOVE:
        if (exitArmed) {
          for (int i = 0; i < 2; i++) {
            int idx = e.findPointerIndex(exitIds[i]);
            if (idx < 0 || Math.hypot(e.getX(idx) - exitX[i], e.getY(idx) - exitY[i]) > EXIT_SLOP_PX) {
              cancelExit();
              break;
            }
          }
        }
        break;
      case MotionEvent.ACTION_POINTER_UP:
      case MotionEvent.ACTION_UP:
      case MotionEvent.ACTION_CANCEL:
        cancelExit();
        break;
      default:
        break;
    }
    return super.dispatchTouchEvent(e);
  }

  private void cancelExit() {
    if (!exitArmed) return;
    exitArmed = false;
    handler.removeCallbacks(openSettings);
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) {
      getWindow().getDecorView().setSystemUiVisibility(
          View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
              | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
              | View.SYSTEM_UI_FLAG_FULLSCREEN
              | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
              | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
              | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
  }

  @Override
  protected void onResume() {
    super.onResume();
    SensorManager sm = (SensorManager) getSystemService(SENSOR_SERVICE);
    Sensor light = sm.getDefaultSensor(Sensor.TYPE_LIGHT);
    if (light != null) sm.registerListener(luxListener, light, SensorManager.SENSOR_DELAY_NORMAL);
  }

  @Override
  protected void onPause() {
    super.onPause();
    ((SensorManager) getSystemService(SENSOR_SERVICE)).unregisterListener(luxListener);
    if (recording) stopRecording();
  }

  @Override
  public void onBackPressed() {
    // Home screen: back never leaves the dashboard, it only closes the address screen or the sign-in page.
    if (setup != null && origin != null) closeSetup();
    else if (setup == null && !trusted()) load();
  }
}
