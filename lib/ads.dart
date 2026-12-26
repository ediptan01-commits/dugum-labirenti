import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:google_mobile_ads/google_mobile_ads.dart';

/// AdMob reklam birimleri (Zincir Bağla, Teknolojix AdMob hesabı).
///
/// Kimlikler gizli değildir; uygulama paketinde zaten görünürler.
/// Yalnızca imzalı sürüm (release) gerçek reklam gösterir; test/hata ayıklama derlemesi
/// Google'ın test reklamlarını kullanır, böylece kendi reklamına yanlışlıkla tıklanmaz.
/// Ödüllü birim boşsa ödüllü ipucu seçeneği gösterilmez, ipucu eskisi gibi verilir.
class AdUnits {
  static const _testInterstitial = 'ca-app-pub-3940256099942544/1033173712';
  static const _testRewarded = 'ca-app-pub-3940256099942544/5224354917';
  static const _interstitial = 'ca-app-pub-5866785474078079/6576352219';
  static const _rewarded = 'ca-app-pub-5866785474078079/1324025534';

  /// Ödüllü reklam kullanılabilir mi (gerçek birim tanımlı ya da test derlemesi).
  static bool get rewardedEnabled => !kReleaseMode || _rewarded.isNotEmpty;

  static String get interstitial => kReleaseMode && _interstitial.isNotEmpty ? _interstitial : _testInterstitial;
  static String get rewarded => kReleaseMode && _rewarded.isNotEmpty ? _rewarded : _testRewarded;
}

/// Oyunun reklamları: önce izin (UMP), sonra geçiş ve ödüllü reklam.
///
/// Ne zaman reklam gösterileceğine oyun karar verir (assets/game.html, "Reklamlar").
/// Burada yalnızca reklamlar yüklenir, gösterilir ve durum oyuna bildirilir.
/// Reklam yüklenemezse oyun reklamsız devam eder.
class GameAds {
  GameAds(this._runJs);

  /// Oyuna JavaScript gönderir.
  final Future<void> Function(String js) _runJs;

  InterstitialAd? _interstitial;
  RewardedAd? _rewarded;
  bool _started = false;
  bool _sdkReady = false;
  bool _showing = false;
  bool _privacyRequired = false;
  int _interstitialRetry = 0;
  int _rewardedRetry = 0;
  DateTime _lastInterstitial = DateTime.fromMillisecondsSinceEpoch(0);

  /// Oyunun tarafındaki sıklık sınırına ek güvenlik: iki geçiş reklamı arasında en az bu kadar.
  static const _minInterstitialGap = Duration(seconds: 90);

  /// Uygulama açılınca bir kez: izin formu (gerekirse) ve reklam SDK'sı.
  Future<void> start() async {
    if (_started) return;
    _started = true;
    final info = ConsentInformation.instance;
    final updated = Completer<void>();
    info.requestConsentInfoUpdate(
      ConsentRequestParameters(),
      () async {
        await ConsentForm.loadAndShowConsentFormIfRequired((FormError? _) {});
        if (!updated.isCompleted) updated.complete();
      },
      (FormError _) {
        if (!updated.isCompleted) updated.complete();
      },
    );
    await updated.future.timeout(const Duration(seconds: 20), onTimeout: () {});
    await _refreshConsent();
  }

  Future<void> _refreshConsent() async {
    try {
      final info = ConsentInformation.instance;
      _privacyRequired = await info.getPrivacyOptionsRequirementStatus() == PrivacyOptionsRequirementStatus.required;
      if (await info.canRequestAds()) await _initSdk();
    } catch (_) {}
    await pushState();
  }

  Future<void> _initSdk() async {
    if (_sdkReady) return;
    _sdkReady = true;
    await MobileAds.instance.initialize();
    await MobileAds.instance.updateRequestConfiguration(
      RequestConfiguration(maxAdContentRating: MaxAdContentRating.pg),
    );
    _loadInterstitial();
    if (AdUnits.rewardedEnabled) _loadRewarded();
  }

  Duration _retryDelay(int attempt) => Duration(seconds: min(300, 15 * (1 << min(attempt, 5))));

  void _loadInterstitial() {
    InterstitialAd.load(
      adUnitId: AdUnits.interstitial,
      request: const AdRequest(),
      adLoadCallback: InterstitialAdLoadCallback(
        onAdLoaded: (ad) {
          _interstitial = ad;
          _interstitialRetry = 0;
          pushState();
        },
        onAdFailedToLoad: (error) {
          _interstitial = null;
          Timer(_retryDelay(_interstitialRetry++), _loadInterstitial);
        },
      ),
    );
  }

  void _loadRewarded() {
    RewardedAd.load(
      adUnitId: AdUnits.rewarded,
      request: const AdRequest(),
      rewardedAdLoadCallback: RewardedAdLoadCallback(
        onAdLoaded: (ad) {
          _rewarded = ad;
          _rewardedRetry = 0;
          pushState();
        },
        onAdFailedToLoad: (error) {
          _rewarded = null;
          Timer(_retryDelay(_rewardedRetry++), _loadRewarded);
        },
      ),
    );
  }

  /// Bölümler arasında, oyun isteyince.
  void showInterstitial() {
    final ad = _interstitial;
    if (ad == null || _showing || DateTime.now().difference(_lastInterstitial) < _minInterstitialGap) {
      pushState();
      return;
    }
    _interstitial = null;
    _showing = true;
    _lastInterstitial = DateTime.now();
    ad.fullScreenContentCallback = FullScreenContentCallback<InterstitialAd>(
      onAdDismissedFullScreenContent: (ad) {
        ad.dispose();
        _showing = false;
        _loadInterstitial();
        pushState();
      },
      onAdFailedToShowFullScreenContent: (ad, error) {
        ad.dispose();
        _showing = false;
        _loadInterstitial();
        pushState();
      },
    );
    ad.show();
  }

  /// Oyuncu isteyince: izlerse oyuna ödül bildirilir.
  void showRewarded() {
    final ad = _rewarded;
    if (ad == null || _showing) {
      _result(false);
      return;
    }
    _rewarded = null;
    _showing = true;
    var earned = false;
    ad.fullScreenContentCallback = FullScreenContentCallback<RewardedAd>(
      onAdDismissedFullScreenContent: (ad) {
        ad.dispose();
        _showing = false;
        _result(earned);
        _loadRewarded();
      },
      onAdFailedToShowFullScreenContent: (ad, error) {
        ad.dispose();
        _showing = false;
        _result(false);
        _loadRewarded();
      },
    );
    ad.show(onUserEarnedReward: (_, reward) => earned = true);
  }

  /// Avrupa'daki kullanıcılar için: reklam izin tercihlerini yeniden açar.
  Future<void> showPrivacyOptions() async {
    await ConsentForm.showPrivacyOptionsForm((FormError? _) {});
    await _refreshConsent();
  }

  void _result(bool ok) {
    _runJs('window.bbAdResult && window.bbAdResult("rewarded", $ok)');
    pushState();
  }

  /// Hangi reklamların hazır olduğunu oyuna bildirir (sayfa yüklenince de çağrılır).
  Future<void> pushState() async {
    final state = jsonEncode({
      'ready': {'interstitial': _interstitial != null && !_showing, 'rewarded': _rewarded != null && !_showing},
      'privacy': _privacyRequired,
    });
    try {
      await _runJs('window.bbAdsState && window.bbAdsState($state)');
    } catch (_) {}
  }
}
