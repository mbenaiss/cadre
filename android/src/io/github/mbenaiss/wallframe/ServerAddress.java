package io.github.mbenaiss.wallframe;

import java.io.UnsupportedEncodingException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.util.Locale;

/** Parsing of the typed server address and origin comparison. No Android dependency, see test.sh. */
final class ServerAddress {
  static final int DEFAULT_PORT = 8787;

  private ServerAddress() { }

  /**
   * Turns host, host:port or an http(s) URL into scheme://host:port, or null when invalid.
   * The port is always written so that parsing the result again gives the same address.
   */
  static String parse(String input) {
    if (input == null) return null;
    String text = input.trim();
    if (text.isEmpty()) return null;
    if (!text.contains("://")) text = "http://" + text;
    URI uri = httpUri(text);
    if (uri == null) return null;
    int port = uri.getPort() != -1 ? uri.getPort() : lower(uri.getScheme()).equals("https") ? 443 : DEFAULT_PORT;
    return lower(uri.getScheme()) + "://" + lower(uri.getHost()) + ":" + port;
  }

  /** True when both URLs have the same scheme, host and port. Anything unreadable is false. */
  static boolean sameOrigin(String url, String origin) {
    String a = originOf(url);
    return a != null && a.equals(originOf(origin));
  }

  /** True for the sign-in page of Home Assistant that returns to our server. */
  static boolean isSignIn(String url, String origin) {
    if (originOf(url) == null) return false;
    int query = url.indexOf('?');
    if (query < 0 || !url.substring(0, query).endsWith("/auth/authorize")) return false;
    for (String part : url.substring(query + 1).split("&")) {
      if (!part.startsWith("redirect_uri=")) continue;
      try {
        return sameOrigin(URLDecoder.decode(part.substring("redirect_uri=".length()), "UTF-8"), origin);
      } catch (UnsupportedEncodingException | IllegalArgumentException e) {
        return false;
      }
    }
    return false;
  }

  private static String originOf(String url) {
    if (url == null) return null;
    int sep = url.indexOf("://");
    if (sep < 0) return null;
    // Only scheme and authority are parsed: java.net.URI rejects characters a WebView accepts further on.
    int end = sep + 3;
    while (end < url.length() && "/?#\\".indexOf(url.charAt(end)) < 0) end++;
    URI uri = httpUri(url.substring(0, end));
    if (uri == null) return null;
    String scheme = lower(uri.getScheme());
    int port = uri.getPort() != -1 ? uri.getPort() : scheme.equals("https") ? 443 : 80;
    return scheme + "://" + lower(uri.getHost()) + ":" + port;
  }

  private static URI httpUri(String text) {
    try {
      URI uri = new URI(text);
      String scheme = uri.getScheme() == null ? "" : lower(uri.getScheme());
      if (!scheme.equals("http") && !scheme.equals("https")) return null;
      if (uri.getHost() == null || uri.getRawUserInfo() != null) return null;
      if (uri.getPort() == 0 || uri.getPort() > 65535) return null;
      return uri;
    } catch (URISyntaxException e) {
      return null;
    }
  }

  private static String lower(String s) { return s.toLowerCase(Locale.ROOT); }
}
