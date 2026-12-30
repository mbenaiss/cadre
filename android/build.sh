#!/usr/bin/env bash
# Builds android/build/wallframe.apk without Gradle. Needs JDK 17, Android build-tools 34 and platform 34:
#   brew install openjdk@17 && brew install --cask android-commandlinetools
#   sdkmanager --sdk_root="$ANDROID_HOME" "build-tools;34.0.0" "platforms;android-34"
#
# Usage: ./build.sh
#   VERSION=1.2.0 ./build.sh           version name (MAJOR[.MINOR[.PATCH]], 1.0 by default)
#   KEYSTORE=release.jks KEYSTORE_ALIAS=wallframe KEYSTORE_PASSWORD_FILE=pass.txt ./build.sh
#                                      release signature; without KEYSTORE the Android debug key is used
#   ANDROID_HOME, JAVA_HOME            where the SDK and the JDK are
set -euo pipefail

VERSION="${VERSION:-1.0}"
if ! [[ "$VERSION" =~ ^([0-9]+)(\.([0-9]{1,2}))?(\.([0-9]{1,2}))?$ ]]; then
  echo "VERSION must look like 1, 1.2 or 1.2.3 (got $VERSION)" >&2
  exit 1
fi
VERSION_CODE=$((10#${BASH_REMATCH[1]} * 10000 + 10#${BASH_REMATCH[3]:-0} * 100 + 10#${BASH_REMATCH[5]:-0}))

# Relative paths given by the caller stay valid after the cd below.
absolute() { case "$1" in /*) printf '%s' "$1" ;; *) printf '%s/%s' "$PWD" "$1" ;; esac; }
if [ -n "${KEYSTORE:-}" ]; then
  : "${KEYSTORE_ALIAS:?KEYSTORE_ALIAS is required with KEYSTORE}"
  : "${KEYSTORE_PASSWORD_FILE:?KEYSTORE_PASSWORD_FILE is required with KEYSTORE}"
  KEYSTORE="$(absolute "$KEYSTORE")"
  KEYSTORE_PASSWORD_FILE="$(absolute "$KEYSTORE_PASSWORD_FILE")"
fi

cd "$(dirname "$0")"
ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
BT="$ANDROID_HOME/build-tools/34.0.0"
JAR="$ANDROID_HOME/platforms/android-34/android.jar"
if [ -n "${JAVA_HOME:-}" ]; then PATH="$JAVA_HOME/bin:$PATH"; fi

rm -rf build && mkdir -p build/gen build/classes

"$BT/aapt2" compile --dir res -o build/res.zip
# Target 28: recent Android refuses to install, or warns about, apps targeting older versions.
"$BT/aapt2" link -o build/base.apk -I "$JAR" --manifest AndroidManifest.xml build/res.zip \
  --java build/gen --min-sdk-version 23 --target-sdk-version 28 --version-code "$VERSION_CODE" --version-name "$VERSION"

javac -Xlint:-options -encoding UTF-8 -source 8 -target 8 -classpath "$JAR" -d build/classes \
  src/io/github/mbenaiss/wallframe/*.java build/gen/io/github/mbenaiss/wallframe/R.java

"$BT/d8" --min-api 23 --lib "$JAR" --output build $(find build/classes -name '*.class')
(cd build && zip -qj base.apk classes.dex)
"$BT/zipalign" -f 4 build/base.apk build/aligned.apk

if [ -z "${KEYSTORE:-}" ]; then
  KEYSTORE="$HOME/.android/debug.keystore"
  KEYSTORE_ALIAS=androiddebugkey
  KEYSTORE_PASSWORD_FILE=build/debug.pass
  # The password of the Android debug keystore is public.
  echo android > "$KEYSTORE_PASSWORD_FILE"
  if [ ! -f "$KEYSTORE" ]; then
    mkdir -p "$(dirname "$KEYSTORE")"
    keytool -genkeypair -keystore "$KEYSTORE" -storepass:file "$KEYSTORE_PASSWORD_FILE" -alias "$KEYSTORE_ALIAS" \
      -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
  fi
  echo "Signing with the debug key"
fi
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-key-alias "$KEYSTORE_ALIAS" --ks-pass "file:$KEYSTORE_PASSWORD_FILE" \
  --out build/wallframe.apk build/aligned.apk
echo "Built android/build/wallframe.apk (version $VERSION, code $VERSION_CODE)"
