#!/usr/bin/env bash
# Emülatörde APK'yı kurar, açar ve çöküp çökmediğini raporlar.
# Kullanım: scripts/launch-test.sh <apk> <etiket>
set -u
APK="$1"; TAG="$2"; PKG=com.teknolojix.dugum_labirenti
mkdir -p build/launch
adb uninstall "$PKG" >/dev/null 2>&1 || true
adb install -r "$APK"
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity"
sleep 25
adb exec-out screencap -p > "build/launch/$TAG.png" || true
adb logcat -d -b crash > "build/launch/$TAG-crash.txt" || true
adb logcat -d > "build/launch/$TAG-logcat.txt" || true
echo "===== $TAG: crash buffer ====="
cat "build/launch/$TAG-crash.txt"
echo "===== $TAG: ilgili logcat ====="
grep -E "AndroidRuntime|FATAL|flutter|Ads|MobileAds|UserMessaging|in_app|AppUpdate|Exception" "build/launch/$TAG-logcat.txt" | tail -150
if adb shell pidof "$PKG" >/dev/null; then
  echo "LAUNCH_RESULT $TAG: ALIVE"
else
  echo "LAUNCH_RESULT $TAG: DEAD"
  echo "$TAG" >> build/launch/failed.txt
fi
