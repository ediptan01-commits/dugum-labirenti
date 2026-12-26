#!/usr/bin/env python3
"""Flutter'ın ürettiği Android projesini sürüm derlemesi için ayarla.

AGP'nin release "lintVital" analizi webview_flutter_android kaynaklarında çöküyor
(NoSuchMethodError: JavaDocParser) ve imzalı APK/AAB üretimini durduruyor.
Bu analiz uygulamanın davranışını etkilemez; burada kapatılır.
"""
import os
import re
from pathlib import Path

root = next((p for p in (Path("android/build.gradle.kts"), Path("android/build.gradle")) if p.exists()), None)
if root is None:
    raise SystemExit("Missing generated android/build.gradle(.kts)")
block = '''
// Zincir Bağla: release lint analizi eklentide çöktüğü için kapalı.
subprojects {
    tasks.configureEach {
        if (name.startsWith("lintVital")) {
            enabled = false
        }
    }
}
'''
text = root.read_text()
if "lintVital" not in text:
    root.write_text(text.rstrip() + "\n" + block)

app = next((p for p in (Path("android/app/build.gradle.kts"), Path("android/app/build.gradle")) if p.exists()), None)
if app is None:
    raise SystemExit("Missing generated android/app/build.gradle(.kts)")
text = app.read_text()
if "checkReleaseBuilds" not in text:
    marker = "android {"
    if marker not in text:
        raise SystemExit("android block not found in app Gradle file")
    lint = "    lint {\n        checkReleaseBuilds = false\n        abortOnError = false\n    }\n" if app.suffix == ".kts" else "    lint {\n        checkReleaseBuilds false\n        abortOnError false\n    }\n"
    text = text.replace(marker, marker + "\n" + lint, 1)
    app.write_text(text)

# AdMob uygulama kimliği (Zincir Bağla). Gizli değildir; ADMOB_APP_ID ile değiştirilebilir.
APP_ID = "ca-app-pub-5866785474078079~1099151487"
TEST_APP_ID = "ca-app-pub-3940256099942544~3347511713"
app_id = os.environ.get("ADMOB_APP_ID", "").strip() or APP_ID
if not re.fullmatch(r"ca-app-pub-\d{16}~\d{10}", app_id):
    raise SystemExit("ADMOB_APP_ID biçimi hatalı (ör. ca-app-pub-1234567890123456~1234567890)")
manifest = Path("android/app/src/main/AndroidManifest.xml")
text = manifest.read_text()
if "com.google.android.gms.ads.APPLICATION_ID" not in text:
    meta = f'        <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="{app_id}"/>\n'
    text, n = re.subn(r"(<application[^>]*>\n)", lambda m: m.group(1) + meta, text, count=1)
    if n != 1:
        raise SystemExit("application tag not found in AndroidManifest.xml")
    manifest.write_text(text)
print("Android Gradle configured: release lintVital disabled.")
print("AdMob app id: " + ("TEST (Google test reklamları)" if app_id == TEST_APP_ID else app_id))
