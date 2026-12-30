#!/usr/bin/env bash
# Runs the plain Java tests. Needs a JDK 17, no Android SDK.
set -euo pipefail
cd "$(dirname "$0")"
if [ -n "${JAVA_HOME:-}" ]; then PATH="$JAVA_HOME/bin:$PATH"; fi

out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
javac -Xlint:all -Werror -encoding UTF-8 -d "$out" src/io/github/mbenaiss/wallframe/ServerAddress.java test/*.java
java -cp "$out" io.github.mbenaiss.wallframe.ServerAddressTest
