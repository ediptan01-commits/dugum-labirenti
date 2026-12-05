#!/usr/bin/env python3
"""Flutter'ın ürettiği Android projesini sürüm derlemesi için ayarla.

AGP'nin release "lintVital" analizi webview_flutter_android kaynaklarında çöküyor
(NoSuchMethodError: JavaDocParser) ve imzalı APK/AAB üretimini durduruyor.
Bu analiz uygulamanın davranışını etkilemez; burada kapatılır.
"""
from pathlib import Path

root = next((p for p in (Path("android/build.gradle.kts"), Path("android/build.gradle")) if p.exists()), None)
if root is None:
    raise SystemExit("Missing generated android/build.gradle(.kts)")
block = '''
// Blok Birleştirme: release lint analizi eklentide çöktüğü için kapalı.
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
print("Android Gradle configured: release lintVital disabled.")
