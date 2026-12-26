# Zincir Bağla (eski adı: Blok Birleştirme)

Android için Flutter/WebView bulmaca oyunu (depo adı: `dugum-labirenti`). 3 eğitim bölümü, 7 pakette 140 bölüm (Başlangıç, Kıvrımlar, Kapılar, Usta, Köprüler, Oklar, Portallar; 7×7'den 10×10'a, 6 renge kadar), her gün yeni bir **Günün Bulmacası**, **sonsuz mod**, günlük görevler, rozetler ve temalar içerir. Numaralı beyaz blokları sırayla bağlarsın; yollar kendi renginin kristalinden geçmek zorunda, kapılar ise önceki bağlantılar bitince açılır.

## Oyun içeriği

- **Oyunun tamamı tek dosyada:** `assets/game.html`. Stil, bölüm verisi, çözücü ve oyun mantığı burada; Flutter (`lib/main.dart`) bu dosyayı yalnızca WebView'da açar.
- **Çözücü** (`Solver`, `SOLVER BEGIN/END` arası): oyuncunun o anki tahtasından devam eden geçerli bir çözüm arar. Üç yerde kullanılır:
  - 💡 İpucu oyuncunun kendi yolundan devam eder.
  - Bir yol sonraki bağlantıları kapatırsa oyuncu uyarılır.
  - Doğrulama betiği her bölümün çözülebildiğini bununla kontrol eder.
- **Günün Bulmacası** (`Daily`, `DAILY BEGIN/END` arası): tarih tohumlu, herkes için aynı bulmacayı cihazda üretir, çözücüyle en sıkı adayı seçer; seri `bb_daily_v1` içinde tutulur.
- **Kayıt:** `bb_progress_v3` (localStorage). v1.1'in `nexus_progress_v2` kaydı ilk açılışta bir kez taşınır. Eğitim bölümleri eklenir; 9–20. bölümlerin yıldız ve puanları `LEGACY_ORDER` ile yeni yerlerine gider.
- **Mekanikler:** köprü (`bridges`, iki yol dik geçer, köprüde dönülmez), tek yön oku (`arrows`, `d`: 0 yukarı, 1 aşağı, 2 sol, 3 sağ) ve portal (`portals`, eş hücreler; yol girince eşinden çıkar). Kurallar `scripts/level-rules.cjs` ile tasarım yollarında, çözücüde ve oyunda aynıdır.
- **Sonsuz mod:** `Daily.random(spec, seed)` cihazda mekanikli bölüm üretir; açılan paketlerin mekanikleri karışır. Kayıt `bb_endless_v1`.
- **Görevler, rozetler, temalar:** `bb_quests_v1`, `bb_stats_v1`, `bb_badges_v1`, `bb_theme_v1`.
- **Reklamlar (AdMob):** `lib/ads.dart` izin formu (UMP), geçiş ve ödüllü reklamı yükler; ne zaman gösterileceğine `game.html` karar verir (bölüm aralarında 3 bölümde bir / 3 dk arayla, ilk 6 bölüm reklamsız; isteğe bağlı ödüllü ipucu). Sayaç `bb_ads_v1`. Gerçek kimlikler `lib/ads.dart` ve `scripts/configure_android.py` içinde; debug derleme test reklamı gösterir. Ayrıntı: `docs/play-store-hazirlik.md`.
- **Güncelleme penceresi:** `lib/main.dart` açılışta Play'de yeni sürüm arar (`in_app_update`), varsa `game.html` içindeki `#update` penceresini açar; "Daha sonra" 3 gün susturur (`bb_update_v1`).
- **Zorluk etiketleri ölçülerek belirlenir:** kör arama eforu ve çözüm sayısı. `scripts/validate-levels.cjs` etiketlerin ölçümle uyuştuğunu denetler ve rapor tablosunu basar.

## Testler

```sh
node scripts/validate-levels.cjs   # veri bütünlüğü, çözülebilirlik, kopya bölüm yok, zorluk raporu
node scripts/test-game.cjs         # Playwright ile gerçek oynanış testi ve mağaza ekran görüntüleri (build/store-assets)
```

`test-game.cjs` şunları doğrular:
- Bütün bölümler dokunarak oynanabiliyor.
- Her bölüm yalnızca ipucu düğmesiyle çözülebiliyor.
- Kurallar penceresi, farklı ama geçerli yollar, çıkmaz uyarısı ve yol düzeltme çalışıyor.
- Kristale uğramadan hedefe girilemiyor.
- Eski kayıt taşınıyor ve oyun kaldığı yerden devam ediyor.

## GitHub Actions

[Android derlemeleri](https://github.com/ediptan01-commits/dugum-labirenti/actions)

- **Zincir-Bagla-TEST-APK**: test için; Play Store'a yüklenmez.
- **Zincir-Bagla-PLAY-SIGNED-AAB**: yalnızca gerçek ve özel bir upload key tanımlandıysa oluşturulur.
- **Zincir-Bagla-SIGNED-APK**: aynı özel anahtarla imzalanan dağıtım APK'sı.

## İlk Google Play yükleme imzası

Google Play App Signing kullan. Play Console'da yeni uygulama oluşturduktan sonra yükleme anahtarını güvenli bir yerde sakla.

Kendi bilgisayarında, kimseyle paylaşmayacağın bir klasörde örnek komut:

```sh
keytool -genkeypair -v -keystore upload-keystore.jks -storetype JKS -keyalg RSA -keysize 3072 -validity 10000 -alias upload
```

Oluşan **upload-keystore.jks** dosyasını ve parolaları yedekle. **Depoya, sohbet mesajına veya herkese açık bir dosya paylaşımına ekleme.**

Keystore dosyasını tek satırlık base64'e çevir:

- macOS/Linux: `base64 -w 0 upload-keystore.jks` (macOS'ta `base64 < upload-keystore.jks | tr -d '\\n'`)
- Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("upload-keystore.jks"))`

GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** yoluyla şu dört sırrı oluştur:

1. `PLAY_UPLOAD_KEYSTORE_BASE64` — keystore dosyasının base64 içeriği.
2. `PLAY_STORE_PASSWORD` — keystore parolası.
3. `PLAY_KEY_PASSWORD` — `upload` anahtarının parolası.
4. `PLAY_KEY_ALIAS` — `upload`.

Sırları ekledikten sonra Actions bölümünden workflow'u yeniden çalıştır. Başarılı çalışmada **Zincir-Bagla-PLAY-SIGNED-AAB** indir. Workflow `jarsigner -verify` ile AAB imzasını da doğrular.

## Kimlik ve sürüm

- Uygulama kimliği: `com.teknolojix.dugum_labirenti` (Flutter'ın `--org com.teknolojix` + proje adı sonucu)
- Sürüm: `1.5.0+7` (her Play yüklemesinde `+` sonrası sayı artırılmalı)
- Google Play'e ilk kayıt öncesinde kimliği kesinleştir. İlk yüklemeden sonra kimlik değiştirilemez.
- İlk AAB yüklemesi için Play Console'da `Yeni uygulama oluştur` ekranını tamamla.

## Önemli

Secrets tanımlanmadan oluşturulan test APK Play Store'a uygun AAB yerine geçmez. İş akışı bilinçli olarak secrets yokken Play AAB üretmez. Uygulama ikonunu, veri güvenliği beyanını, mağaza görsellerini ve testleri ayrıca tamamla.
