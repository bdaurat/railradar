#!/bin/sh
# Contrôle sur émulateur : installe l'APK, affiche l'aperçu des trois tailles du widget
# avec les données réelles (jour puis nuit) et l'écran des favoris, et vérifie l'absence de plantage.
set -x
APK="$1"; OUT="$2"; FAVS="$3"
mkdir -p "$OUT"
adb root >/dev/null 2>&1; sleep 3
adb shell setprop persist.sys.timezone Europe/Paris
adb shell settings put global window_animation_scale 0
adb install -r "$APK" || exit 1
adb logcat -c
adb shell cmd uimode night no
adb shell am start -W -n io.github.bdaurat.railradar/.PreviewActivity --es favs "'$FAVS'"
sleep 30
adb exec-out screencap -p > "$OUT/apercu-jour.png"
adb shell am force-stop io.github.bdaurat.railradar
adb shell cmd uimode night yes
sleep 2
adb shell am start -W -n io.github.bdaurat.railradar/.PreviewActivity
sleep 30
adb exec-out screencap -p > "$OUT/apercu-nuit.png"
adb shell am force-stop io.github.bdaurat.railradar
adb shell cmd uimode night no
sleep 2
adb shell am start -W -n io.github.bdaurat.railradar/.SettingsActivity
sleep 5
adb exec-out screencap -p > "$OUT/favoris.png"
adb logcat -d > "$OUT/logcat.txt"
if grep -E "FATAL EXCEPTION|AndroidRuntime: Process: io.github.bdaurat" "$OUT/logcat.txt"; then echo "Plantage détecté"; exit 1; fi
exit 0
