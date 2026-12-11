#!/bin/bash
# Builds the three APKs (member, owner, admin) without Gradle. Needs: JDK 11+, Android SDK (platform android-34, build-tools 34.0.0), python3 with Pillow.
set -e
cd "$(dirname "$0")"
SDK=${ANDROID_HOME:-$HOME/android/sdk}; BT=$SDK/build-tools/34.0.0; AJ=$SDK/platforms/android-34/android.jar
OUT=${OUT:-out}; rm -rf build $OUT; mkdir -p build $OUT
[ -f spx-release.keystore ] || keytool -genkeypair -keystore spx-release.keystore -storepass spxgymos-change-me -keypass spxgymos-change-me -alias spx -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=SPX GYM OS" >/dev/null 2>&1
mkdir -p build/classes && javac -source 8 -target 8 -bootclasspath "$AJ" -d build/classes src/in/spx/gym/MainActivity.java 2>&1 | grep -v "warning" || true
$BT/d8 --release --lib "$AJ" --min-api 24 --output build $(find build/classes -name '*.class')
for role in member owner admin; do
  L=$(python3 -c "print({'member':'SPX GYM Member','owner':'SPX GYM Owner','admin':'SPX GYM Admin'}['$role'])")
  D=build/$role; mkdir -p $D/res
  python3 - <<PY
from PIL import Image
import os
for d,s in [('mdpi',48),('hdpi',72),('xhdpi',96),('xxhdpi',144),('xxxhdpi',192)]:
    os.makedirs('$D/res/mipmap-'+d,exist_ok=True)
    Image.open('../public/$role/icon-512.png').convert('RGBA').resize((s,s),Image.LANCZOS).save('$D/res/mipmap-'+d+'/ic_launcher.png')
PY
  cat > $D/AndroidManifest.xml <<XML
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="in.spx.gym.$role" android:versionCode="4" android:versionName="1.0.2">
  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34"/>
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>
  <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION"/>
  <uses-permission android:name="android.permission.CAMERA"/>
  <uses-feature android:name="android.hardware.camera" android:required="false"/>
  <application android:label="$L" android:icon="@mipmap/ic_launcher" android:allowBackup="false" android:usesCleartextTraffic="true" android:theme="@android:style/Theme.DeviceDefault.NoActionBar">
    <meta-data android:name="spx_role" android:value="$role"/>
    <activity android:name="in.spx.gym.MainActivity" android:exported="true" android:configChanges="orientation|screenSize|keyboardHidden|keyboard" android:windowSoftInputMode="adjustResize">
      <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
    </activity>
  </application>
</manifest>
XML
  $BT/aapt2 compile --dir $D/res -o $D/res.zip
  $BT/aapt2 link -I "$AJ" --manifest $D/AndroidManifest.xml --min-sdk-version 24 --target-sdk-version 34 -o $D/base.apk $D/res.zip
  (cd build && zip -q -j ../$D/base.apk classes.dex)
  $BT/zipalign -f 4 $D/base.apk $D/aligned.apk
  $BT/apksigner sign --ks spx-release.keystore --ks-pass pass:spxgymos-change-me --key-pass pass:spxgymos-change-me --out $OUT/spx-gym-$role.apk $D/aligned.apk
  $BT/apksigner verify $OUT/spx-gym-$role.apk && echo "built $OUT/spx-gym-$role.apk"
done
ls -la $OUT
