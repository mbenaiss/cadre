package io.github.mbenaiss.wallframe;

import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;

import javax.net.ssl.SSLException;

/** Screen that asks for the server address and checks it before handing it over. */
final class SetupScreen extends ScrollView {
  interface Listener {
    void onAddress(String origin);
    void onCancel();
  }

  private static final int BACKGROUND = 0xFFF2EDE4;
  private static final int TEXT = 0xFF2B2622;
  private static final int MUTED = 0xFF6F665E;
  private static final int ACCENT = 0xFF8A5A3B;
  private static final int ERROR = 0xFF9B2C1F;
  private static final int TIMEOUT_MS = 5000;

  private final Listener listener;
  private final EditText field;
  private final TextView message;
  private final Button next;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private boolean closed;

  SetupScreen(Context context, String current, Listener listener) {
    super(context);
    this.listener = listener;
    setBackgroundColor(BACKGROUND);
    setFillViewport(true);
    setClickable(true);

    LinearLayout page = new LinearLayout(context);
    page.setOrientation(LinearLayout.VERTICAL);
    page.setGravity(Gravity.CENTER_HORIZONTAL);
    int screenHeight = getResources().getDisplayMetrics().heightPixels;
    // Kept in the upper half: the landscape keyboard covers the rest.
    page.setPadding(dp(24), Math.max(dp(16), screenHeight / 16), dp(24), dp(24));
    int width = Math.min(dp(520), getResources().getDisplayMetrics().widthPixels - dp(48));

    TextView title = text("Wallframe", 30, TEXT);
    title.setTypeface(Typeface.create(Typeface.SERIF, Typeface.BOLD));
    page.addView(title, row(width, 0));
    page.addView(text(tr("Server address", "Adresse du serveur"), 18, MUTED), row(width, 8));

    field = new EditText(context);
    field.setSingleLine(true);
    field.setTextSize(22);
    field.setTextColor(TEXT);
    field.setHintTextColor(0xFFA79E94);
    field.setHint("192.168.1.10:8787");
    field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
    field.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
    field.setBackground(box(0xFFFFFFFF, 0xFFD8CFC2));
    field.setPadding(dp(16), dp(12), dp(16), dp(12));
    if (current != null) field.setText(current);
    field.setOnEditorActionListener(new TextView.OnEditorActionListener() {
      @Override
      public boolean onEditorAction(TextView v, int action, KeyEvent event) {
        // A hardware Enter sends both key down and key up.
        if (event == null || event.getAction() == KeyEvent.ACTION_DOWN) submit();
        return true;
      }
    });
    page.addView(field, row(width, 12));

    message = text("", 17, ERROR);
    message.setMinLines(2);
    page.addView(message, row(width, 8));

    next = button(tr("Continue", "Continuer"), 0xFFFFFFFF, box(ACCENT, ACCENT));
    next.setOnClickListener(new OnClickListener() {
      @Override
      public void onClick(View v) { submit(); }
    });
    page.addView(next, row(width, 4));

    if (current != null) {
      Button cancel = button(tr("Cancel", "Annuler"), ACCENT, box(BACKGROUND, BACKGROUND));
      cancel.setOnClickListener(new OnClickListener() {
        @Override
        public void onClick(View v) { SetupScreen.this.listener.onCancel(); }
      });
      page.addView(cancel, row(width, 8));
    }
    addView(page);
  }

  /** French on a French device, English everywhere else. */
  static String tr(String en, String fr) { return "fr".equals(Locale.getDefault().getLanguage()) ? fr : en; }

  /** Ignores a check still running. */
  void close() {
    closed = true;
    hideKeyboard();
  }

  private void hideKeyboard() {
    InputMethodManager ime = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
    ime.hideSoftInputFromWindow(getWindowToken(), 0);
  }

  private void submit() {
    if (!next.isEnabled()) return;
    // On a phone in landscape the keyboard would hide the message and the button.
    hideKeyboard();
    final String origin = ServerAddress.parse(field.getText().toString());
    if (origin == null) {
      show(tr("This address is not valid. Example: 192.168.1.10:8787", "Adresse invalide. Exemple : 192.168.1.10:8787"), ERROR);
      return;
    }
    next.setEnabled(false);
    next.setAlpha(0.5f);
    show(tr("Connecting to the server…", "Connexion au serveur…"), MUTED);
    new Thread(new Runnable() {
      @Override
      public void run() {
        final String error = check(origin);
        handler.post(new Runnable() {
          @Override
          public void run() {
            if (closed) return;
            next.setEnabled(true);
            next.setAlpha(1f);
            if (error == null) listener.onAddress(origin);
            else show(error, ERROR);
          }
        });
      }
    }).start();
  }

  /** Returns null when GET /health answers like a Wallframe server, otherwise what to tell the user. */
  private static String check(String origin) {
    String notWallframe = tr("This is not a Wallframe server. Check the address and the port.", "Ce n’est pas un serveur Wallframe. Vérifie l’adresse et le port.");
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL(origin + "/health").openConnection();
      c.setConnectTimeout(TIMEOUT_MS);
      c.setReadTimeout(TIMEOUT_MS);
      c.setInstanceFollowRedirects(false);
      c.setUseCaches(false);
      if (c.getResponseCode() != 200) return notWallframe;
      byte[] buf = new byte[1024];
      int length = 0;
      try (InputStream in = c.getInputStream()) {
        int n;
        while (length < buf.length && (n = in.read(buf, length, buf.length - length)) > 0) length += n;
      }
      return new JSONObject(new String(buf, 0, length, "UTF-8")).optBoolean("ok") ? null : notWallframe;
    } catch (JSONException e) {
      return notWallframe;
    } catch (SSLException e) {
      return tr("HTTPS refused: this device does not know the certificate, or the server uses http.", "Connexion HTTPS refusée : certificat non reconnu par cet appareil, ou serveur en http.");
    } catch (IOException | RuntimeException e) {
      return tr("The server cannot be reached. Check the address, the Wi-Fi and that the server is running.", "Serveur injoignable. Vérifie l’adresse, le Wi-Fi et que le serveur est démarré.");
    } finally {
      if (c != null) c.disconnect();
    }
  }

  private void show(String text, int color) {
    message.setTextColor(color);
    message.setText(text);
  }

  private TextView text(String value, int sp, int color) {
    TextView v = new TextView(getContext());
    v.setText(value);
    v.setTextSize(sp);
    v.setTextColor(color);
    v.setGravity(Gravity.CENTER);
    return v;
  }

  private Button button(String label, int color, GradientDrawable background) {
    Button b = new Button(getContext());
    b.setText(label);
    b.setAllCaps(false);
    b.setTextSize(19);
    b.setTextColor(color);
    b.setBackground(background);
    b.setStateListAnimator(null);
    b.setMinHeight(dp(52));
    return b;
  }

  private GradientDrawable box(int fill, int stroke) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(fill);
    d.setStroke(dp(1), stroke);
    d.setCornerRadius(dp(12));
    return d;
  }

  private LinearLayout.LayoutParams row(int width, int top) {
    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(width, LinearLayout.LayoutParams.WRAP_CONTENT);
    lp.topMargin = dp(top);
    return lp;
  }

  private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
