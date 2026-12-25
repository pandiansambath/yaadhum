#!/bin/sh
# Builds the APK without Android Studio, on Ubuntu:
#   sudo apt install default-jdk aapt apksigner zipalign dalvik-exchange libandroid-23-java android-sdk-platform-23
set -e
cd "$(dirname "$0")"
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
S=app/src/main; O=out; rm -rf $O; mkdir -p $O/gen $O/cls
sed 's/<manifest /<manifest package="com.yaadhum.app" /' $S/AndroidManifest.xml > $O/AndroidManifest.xml
aapt package -f -m -J $O/gen -M $O/AndroidManifest.xml -S $S/res -A $S/assets -I $JAR -0 arsc -0 woff2 \
  --min-sdk-version 26 --target-sdk-version 34 --version-code 2 --version-name 0.2 -F $O/raw.apk
javac -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath $JAR -cp stubs -d $O/cls $(find $S/java $O/gen -name '*.java')
rm -rf $O/cls/android
dalvik-exchange --dex --min-sdk-version=26 --output=$O/classes.dex $O/cls
(cd $O && aapt add raw.apk classes.dex >/dev/null)
zipalign -f -p 4 $O/raw.apk $O/aligned.apk
[ -f yaadhum.keystore ] || keytool -genkeypair -keystore yaadhum.keystore -storepass android -keypass android -alias yaadhum -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Yaadhum"
apksigner sign --ks yaadhum.keystore --ks-pass pass:android --out $O/Yaadhum.apk $O/aligned.apk
apksigner verify --verbose $O/Yaadhum.apk | head -5
mkdir -p release && cp $O/Yaadhum.apk release/Yaadhum.apk
ls -l release/Yaadhum.apk
