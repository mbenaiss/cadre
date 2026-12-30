package io.github.mbenaiss.wallframe;

import java.util.Objects;

public class ServerAddressTest {
  private static int failures;
  private static int checks;

  public static void main(String[] args) {
    parses("192.0.2.10", "http://192.0.2.10:8787");
    parses("192.0.2.10:8123", "http://192.0.2.10:8123");
    parses("  192.0.2.10:8787  ", "http://192.0.2.10:8787");
    parses("wallframe.local", "http://wallframe.local:8787");
    parses("wallframe.local:9000", "http://wallframe.local:9000");
    parses("http://192.0.2.10", "http://192.0.2.10:8787");
    parses("HTTP://Wallframe.Local:8787/", "http://wallframe.local:8787");
    parses("https://wallframe.example.org", "https://wallframe.example.org:443");
    parses("https://wallframe.example.org:443", "https://wallframe.example.org:443");
    parses("http://192.0.2.10:8787/app/index.html", "http://192.0.2.10:8787");
    parses("[2001:db8::10]:8787", "http://[2001:db8::10]:8787");
    for (String bad : new String[] {null, "", "   ", "http://", "ftp://192.0.2.10", "192.0.2.10:0", "192.0.2.10:99999",
        "192.0.2.10:abc", "192.0.2 .10", "mon serveur", "zoe@192.0.2.10", "192.0.2.300", ":8787"}) {
      parses(bad, null);
    }

    String origin = "http://192.0.2.10:8787";
    same("http://192.0.2.10:8787/", origin, true);
    same("http://192.0.2.10:8787/app/index.html?t=1#x|y", origin, true);
    same("HTTP://192.0.2.10:8787", origin, true);
    same("http://192.0.2.10:8787.evil.example/", origin, false);
    same("http://192.0.2.10:8787@evil.example/", origin, false);
    same("http://evil.example\\@192.0.2.10:8787/", origin, false);
    same("http://evil.example/http://192.0.2.10:8787/", origin, false);
    same("http://192.0.2.10:87870/", origin, false);
    same("http://192.0.2.10:878/", origin, false);
    same("https://192.0.2.10:8787/", origin, false);
    same("http://192.0.2.11:8787/", origin, false);
    same("about:blank", origin, false);
    same("data:text/html,x", origin, false);
    same("", origin, false);
    same(null, origin, false);
    same("http://192.0.2.10:8787/", null, false);
    same("http://wallframe.local/app/", "http://wallframe.local:80", true);
    same("https://wallframe.example.org/", "https://wallframe.example.org:443", true);
    same("https://wallframe.example.org.evil.example/", "https://wallframe.example.org:443", false);

    String back = "&redirect_uri=http%3A%2F%2F192.0.2.10%3A8787%2Fsetup%2Fhome%2Fback&state=k3f9";
    signIn("http://192.0.2.20:8123/auth/authorize?response_type=code" + back, origin, true);
    signIn("https://home.example.org/auth/authorize?response_type=code" + back, origin, true);
    signIn("http://192.0.2.20:8123/lovelace?x=1" + back, origin, false);
    signIn("http://192.0.2.20:8123/auth/authorize", origin, false);
    signIn("http://192.0.2.20:8123/auth/authorize?redirect_uri=http%3A%2F%2Fevil.example%2F", origin, false);
    signIn("http://192.0.2.20:8123/auth/authorize?redirect_uri=http%3A%2F%2F192.0.2.10%3A8787%40evil.example%2F", origin, false);
    signIn("http://192.0.2.20:8123/auth/authorize?redirect_uri=%zz", origin, false);
    signIn("javascript:alert(1)//auth/authorize?a=1" + back, origin, false);
    signIn("http://192.0.2.20:8123/auth/authorize?a=1" + back, null, false);
    signIn(null, origin, false);

    if (failures > 0) {
      System.err.println(failures + " of " + checks + " checks failed");
      System.exit(1);
    }
    System.out.println(checks + " checks passed");
  }

  private static void parses(String input, String expected) {
    check("parse(" + input + ")", ServerAddress.parse(input), expected);
  }

  private static void same(String url, String origin, boolean expected) {
    check("sameOrigin(" + url + ", " + origin + ")", ServerAddress.sameOrigin(url, origin), expected);
  }

  private static void signIn(String url, String origin, boolean expected) {
    check("isSignIn(" + url + ", " + origin + ")", ServerAddress.isSignIn(url, origin), expected);
  }

  private static void check(String name, Object actual, Object expected) {
    checks++;
    if (!Objects.equals(actual, expected)) {
      failures++;
      System.err.println(name + " = " + actual + ", expected " + expected);
    }
  }
}
