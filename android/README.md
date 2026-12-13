# غلاف الأندرويد

ده مصدر الـ APK اللي بيتسطّب على الموبايل: تطبيق أندرويد صغير (نشاط واحد + WebView) بيفتح صفحة
`preview/study-planner.html` نفسها اللي جوه التطبيق، بالحرف. مفيش أي منطق تخطيط هنا؛ كل المحرك
وكل الواجهة في الصفحة، والغلاف مسؤوليته أربع حاجات بس:

- التخزين: تشغيل `localStorage` في الـ WebView، والصفحة بتتحمّل من أصل تطبيق عادي
  (`https://appassets.local/`) مش من `file://`، لأن التخزين على `file://` مش مضمون على كل نسخ WebView.
  ولو التخزين مش شغال، الغلاف بيطلّع رسالة تنبيه بدل ما البيانات تضيع في الهدوء.
- التصدير: مستمع تنزيل بيستلم ملف JSON من الصفحة (blob) ويكتبه في Downloads، ويقول للمستخدم اتحفظ فين.
- الاستيراد: منتقي الملفات في النظام متوصّل بـ `<input type="file">` اللي في الصفحة.
- الحوارات: `alert` و`confirm` و`prompt` بتظهر في نافذة أندرويد، وبدون كده الـ WebView بيبلعها بصمت.

## المحتويات

- `AndroidManifest.xml` — النشاط، الإصدار، والأذونات (مفيش أي إذن مطلوب: التطبيق شغال أوفلاين بالكامل).
- `src/com/mo/studyplanner/MainActivity.java` — النشاط نفسه: الـ WebView، التخزين، التصدير، الاستيراد، الحوارات.
- `res/values/strings.xml` — اسم التطبيق.
- `res/values/styles.xml` — الثيم الداكن (خلفية وشريط حالة بنفس لون الصفحة).
- `res/mipmap-*/ic_launcher.png` — الأيقونة.
- `build.sh` — البناء من غير Gradle.

مفيش ملف `layout.xml` عن قصد: مفيش واجهة XML، الـ WebView هو محتوى النشاط وبيتعمل في الكود،
وأي layout هنا كان هيبقى ملف ميت.

## البناء

محتاج JDK ٨+ و Android SDK فيه `build-tools` و`platforms`. الأرقام المستخدمة:
`minSdk 21`، `targetSdk 34`، و`compileSdk` 35 (بيتبني على `android-35/android.jar`).

```bash
ANDROID_SDK=/path/to/android-sdk ./android/build.sh
```

المتغيرات الاختيارية: `BUILD_TOOLS`، `PLATFORM_JAR`، `VERSION_CODE`، `VERSION_NAME`،
و`ECJ_JAR` لو الجهاز مفيهوش `javac` (البناء هنا اتعمل بـ `ecj`).

الصفحة بتتنسخ من `preview/study-planner.html` عند البناء، فمفيش نسخة تانية منها في المستودع
تتفرّع عن الأصل. لو عايز تتأكد إن اللي جوه الـ APK هو صفحة المستودع:

```bash
unzip -p study-planner-0.4.apk assets/index.html | cmp - preview/study-planner.html && echo identical
```

## التوقيع

التوقيع مش جزء من المستودع، ومقصود: مفتاح التوقيع وكلمة سرّه مش بيتحفظوا في git.

- تحديثات التطبيق لازم تتوقّع بنفس المفتاح، وإلا أندرويد بيرفض التحديث. يعني المفتاح لازم يتحفظ
  في مكان خاص ومستقر (مش في المستودع) ويستخدم في كل إصدار.
- البناء الموقّع بياخد مسار المفتاح وملف فيه كلمة السر:

```bash
ANDROID_SDK=/path/to/android-sdk \
KEYSTORE=/secure/study-planner-release.jks \
KS_PASS_FILE=/secure/keystore-pass.txt \
./android/build.sh
```

الملف `KS_PASS_FILE` أول سطر فيه كلمة سر المفتاح (بـ `pass:` قبله أو من غيره)، والسكربت بيجهّز
منه نسخة مؤقتة بالسطرين اللي `apksigner` بيطلبهم ويمسحها بعد البناء. الملف لازم يكون مقروء للمالك بس.
من غير المتغيرين دول البناء بيطلع APK غير موقّع، وده مفيد للتأكد من الكود بس مش للتسطيب.
