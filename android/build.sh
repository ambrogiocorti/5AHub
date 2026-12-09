#!/usr/bin/env bash
# Compila l'APK (targetSdk 34: Android 15+ rifiuta le app con target < 24) della Lavagna 5A senza Gradle, con gli strumenti Android di Ubuntu:
#   sudo apt install android-sdk-build-tools android-sdk-platform-23 dalvik-exchange apksigner zipalign
# Uso: ./build.sh [keystore]   (senza keystore ne crea uno in ~/.5ahub-lavagna.keystore)
# PUBBLICO=1 ./build.sh → APK senza elenco studenti, da pubblicare in site/app/ per l'aggiornamento automatico.
set -euo pipefail
cd "$(dirname "$0")"
SDK=/usr/lib/android-sdk
JAR=$SDK/platforms/android-23/android.jar
KS=${1:-$HOME/.5ahub-lavagna.keystore}
PASS=${KS_PASS:-lavagna5a}
rm -rf build && mkdir -p build/gen build/obj
# Elenco studenti: android/studenti.txt (un nome per riga) resta fuori da GitHub e finisce solo nell'APK.
ASSETS=()
if [ -f studenti.txt ] && [ -z "${PUBBLICO:-}" ]; then mkdir -p build/assets && cp studenti.txt build/assets/ && ASSETS=(-A build/assets); fi
aapt package -f -0 arsc -m -J build/gen -M AndroidManifest.xml -S res "${ASSETS[@]}" -I "$JAR" -F build/unaligned.apk
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath "$JAR" -d build/obj \
  $(find src build/gen -name '*.java')
dalvik-exchange --dex --output=build/classes.dex build/obj
(cd build && aapt add -f unaligned.apk classes.dex >/dev/null)
zipalign -f 4 build/unaligned.apk build/aligned.apk
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -alias lavagna -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$PASS" -keypass "$PASS" -dname "CN=5AHub Lavagna, O=5A INF, C=IT" >/dev/null 2>&1
fi
apksigner sign --ks "$KS" --ks-key-alias lavagna --ks-pass "pass:$PASS" --key-pass "pass:$PASS" \
  --out Lavagna-5A.apk build/aligned.apk
apksigner verify Lavagna-5A.apk && echo "Creato: $(pwd)/Lavagna-5A.apk"
