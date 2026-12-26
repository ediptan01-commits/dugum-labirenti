import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:in_app_review/in_app_review.dart';
import 'package:share_plus/share_plus.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import 'ads.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Oyun dikey ekran için tasarlandı.
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.dark,
      systemNavigationBarColor: Color(0xFFE7F0FF),
      systemNavigationBarIconBrightness: Brightness.dark,
    ),
  );
  runApp(const DugumLabirentiApp());
}

class DugumLabirentiApp extends StatelessWidget {
  const DugumLabirentiApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Zincir Bağla',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(useMaterial3: true),
      home: const GamePage(),
    );
  }
}

class GamePage extends StatefulWidget {
  const GamePage({super.key});

  @override
  State<GamePage> createState() => _GamePageState();
}

class _GamePageState extends State<GamePage> {
  late final WebViewController _controller;
  late final GameAds _ads = GameAds((js) => _controller.runJavaScript(js));
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(const Color(0xFFE7F0FF))
      ..addJavaScriptChannel('BBNative', onMessageReceived: (m) => _onGameMessage(m.message))
      ..setNavigationDelegate(
        NavigationDelegate(
          // Oyun çevrimdışıdır; paket dışındaki hiçbir adrese gidilmez.
          onNavigationRequest: (request) {
            final url = request.url;
            final local = url.startsWith('file:') || url.startsWith('about:') || url.startsWith('data:');
            return local ? NavigationDecision.navigate : NavigationDecision.prevent;
          },
          onPageFinished: (_) {
            if (mounted) setState(() => _loading = false);
            _ads.pushState();
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame == true && mounted) {
              setState(() {
                _loading = false;
                _error = error.description;
              });
            }
          },
        ),
      );
    final platform = _controller.platform;
    if (platform is AndroidWebViewController) {
      // Telefonun yazı boyutu ayarı tahta düzenini bozmasın.
      platform.setTextZoom(100);
      platform.setMediaPlaybackRequiresUserGesture(false);
    }
    _controller.loadFlutterAsset('assets/game.html');
    // İzin formu ve reklamlar oyun açıldıktan sonra hazırlanır; oyunu bekletmez.
    Future<void>.delayed(const Duration(milliseconds: 800), () => _ads.start());
  }

  /// Oyundan gelen istekler: titreşim, paylaşma, Play puan penceresi ve reklamlar.
  Future<void> _onGameMessage(String raw) async {
    try {
      final msg = jsonDecode(raw);
      if (msg is! Map) return;
      switch (msg['type']) {
        case 'share':
          final text = msg['text'];
          if (text is String && text.isNotEmpty && text.length < 1000) {
            await SharePlus.instance.share(ShareParams(text: text));
          }
        case 'haptic':
          switch (msg['kind']) {
            case 'selection':
              await HapticFeedback.selectionClick();
            case 'light':
              await HapticFeedback.lightImpact();
            case 'medium':
              await HapticFeedback.mediumImpact();
            case 'heavy':
              await HapticFeedback.heavyImpact();
          }
        case 'ad':
          if (msg['kind'] == 'interstitial') _ads.showInterstitial();
          if (msg['kind'] == 'rewarded') _ads.showRewarded();
        case 'privacyOptions':
          await _ads.showPrivacyOptions();
        case 'review':
          final review = InAppReview.instance;
          if (await review.isAvailable()) await review.requestReview();
      }
    } catch (_) {}
  }

  /// Geri tuşu önce oyundaki açık pencereyi kapatır; kapatacak bir şey yoksa uygulamadan çıkar.
  Future<void> _handleBack() async {
    try {
      final result = await _controller.runJavaScriptReturningResult(
        'window.bbBack ? window.bbBack() : false',
      );
      if (result == true || result.toString() == 'true') return;
    } catch (_) {}
    await SystemNavigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _handleBack();
      },
      child: Scaffold(
        backgroundColor: const Color(0xFFE7F0FF),
        body: SafeArea(
          top: false,
          bottom: false,
          child: Stack(
            children: [
              WebViewWidget(controller: _controller),
              if (_loading) const Center(child: CircularProgressIndicator()),
              if (_error != null)
                Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text('Oyun açılamadı: $_error', textAlign: TextAlign.center),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
