#!/usr/bin/env bash
# بناء APK لمساعد المذاكرة من غير Gradle: aapt2 + javac/ecj + d8 + zipalign + apksigner.
#
# المتغيرات المطلوبة:
#   ANDROID_SDK   مسار الـ SDK (لازم يكون فيه build-tools و platforms)
# المتغيرات الاختيارية:
#   BUILD_TOOLS   مجلد build-tools (افتراضي: $ANDROID_SDK/build-tools/34.0.0)
#   PLATFORM_JAR  مسار android.jar (افتراضي: $ANDROID_SDK/platforms/android-35/android.jar)
#   VERSION_CODE / VERSION_NAME   (افتراضي 19 / 0.3.6)
#   ECJ_JAR       مسار ecj.jar لو مفيش javac على الجهاز
#   KEYSTORE      مسار ملف التوقيع. لو مش موجود، البناء بيطلع APK غير موقّع.
#   KS_PASS_FILE  ملف فيه سطر واحد: pass:<كلمة السر>
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"

: "${ANDROID_SDK:?لازم تحدد ANDROID_SDK}"
BT="${BUILD_TOOLS:-$ANDROID_SDK/build-tools/34.0.0}"
PLATFORM_JAR="${PLATFORM_JAR:-$ANDROID_SDK/platforms/android-35/android.jar}"
VERSION_CODE="${VERSION_CODE:-19}"
VERSION_NAME="${VERSION_NAME:-0.3.6}"

OUT="$HERE/out"
rm -rf "$OUT" "$HERE/classes" "$HERE/dex"
mkdir -p "$OUT" "$HERE/classes" "$HERE/dex" "$HERE/assets"

# الصفحة اللي جوه التطبيق هي نفس صفحة المستودع بالحرف
cp "$ROOT/preview/study-planner.html" "$HERE/assets/index.html"

"$BT/aapt2" compile --dir "$HERE/res" -o "$OUT/res.zip"

"$BT/aapt2" link -o "$OUT/base.apk" \
  -I "$PLATFORM_JAR" \
  --manifest "$HERE/AndroidManifest.xml" \
  -A "$HERE/assets" \
  --min-sdk-version 21 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  "$OUT/res.zip"

if command -v javac >/dev/null 2>&1; then
  javac -nowarn -source 8 -target 8 -classpath "$PLATFORM_JAR" -d "$HERE/classes" \
    $(find "$HERE/src" -name '*.java')
else
  : "${ECJ_JAR:?مفيش javac على الجهاز، حدد ECJ_JAR}"
  java -jar "$ECJ_JAR" -source 8 -target 8 -proc:none -nowarn \
    -bootclasspath "$PLATFORM_JAR" -d "$HERE/classes" \
    $(find "$HERE/src" -name '*.java')
fi

"$BT/d8" --lib "$PLATFORM_JAR" --min-api 21 --output "$HERE/dex" \
  $(find "$HERE/classes" -name '*.class')

( cd "$HERE/dex" && zip -q -X "$OUT/base.apk" classes.dex )
"$BT/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

if [ -n "${KEYSTORE:-}" ] && [ -n "${KS_PASS_FILE:-}" ]; then
  # apksigner بيقرا من الملف سطر لكلمة سر المخزن وسطر لكلمة سر المفتاح،
  # فبنجهّز نسخة مؤقتة فيها السطرين ونمسحها بعد البناء.
  PW="$(head -1 "$KS_PASS_FILE" | sed 's/^pass://')"
  if [ -z "$PW" ]; then echo "ملف كلمة السر فاضي: $KS_PASS_FILE"; exit 1; fi
  PWF="$(mktemp)"
  chmod 600 "$PWF"
  printf '%s\n%s\n' "$PW" "$PW" > "$PWF"
  trap 'rm -f "$PWF"' EXIT
  "$BT/apksigner" sign \
    --ks "$KEYSTORE" --ks-key-alias "${KS_ALIAS:-studyplanner}" \
    --ks-pass "file:$PWF" --key-pass "file:$PWF" \
    --min-sdk-version 21 \
    --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
    --out "$OUT/study-planner-$VERSION_NAME.apk" "$OUT/aligned.apk"
  "$BT/apksigner" verify --print-certs "$OUT/study-planner-$VERSION_NAME.apk"
  echo "APK: $OUT/study-planner-$VERSION_NAME.apk"
else
  echo "مفيش KEYSTORE/KS_PASS_FILE: المخرج غير موقّع."
  echo "APK: $OUT/aligned.apk"
fi
