import 'dart:convert';
import 'dart:io';

import 'package:faceguessr_app/config/app_config.dart';
import 'package:faceguessr_app/main.dart';
import 'package:faceguessr_app/models/category.dart';
import 'package:faceguessr_app/models/celebrity.dart';
import 'package:faceguessr_app/models/game_models.dart';
import 'package:faceguessr_app/services/api_service.dart';
import 'package:faceguessr_app/services/duel_socket_service.dart';
import 'package:faceguessr_app/services/local_prefs_service.dart';
import 'package:faceguessr_app/widgets/share_result_sheet.dart';
import 'package:faceguessr_app/screens/quiz_screen.dart';
import 'package:faceguessr_app/screens/duel_game_screen.dart';
import 'package:faceguessr_app/widgets/face_tile.dart';
import 'package:faceguessr_app/widgets/festive.dart';
import 'package:faceguessr_app/widgets/voice_button.dart';
import 'package:faceguessr_app/widgets/interactive_world_map.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:latlong2/latlong.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  // The default test font draws every letter as a full square.
  setUpAll(() async {
    final dir = Platform.environment['FLUTTER_ROOT'];
    if (dir == null) return;
    final loader = FontLoader('Roboto');
    for (final f in ['Regular', 'Bold', 'Black']) {
      final file = File('$dir/bin/cache/artifacts/material_fonts/Roboto-$f.ttf');
      loader.addFont(file.readAsBytes().then((b) => ByteData.sublistView(b)));
    }
    await loader.load();
  });

  test('formatting helpers format numbers and distances', () {
    expect(formatDistanceKm(0.4), '<1 km');
    expect(formatDistanceKm(42), '42 km');
    expect(formatDistanceKm(1250), '1.250 km');
    expect(formatNumber(24500), '24.500');
  });

  test('emoji share text excludes spoilers', () {
    final res = GuessResult(
      roundIndex: 0,
      guessLat: 53.8,
      guessLng: -1.5,
      distanceKm: 12,
      baseScore: 5000,
      bonusMultiplier: 1.0,
      score: 5000,
      bullseye: true,
      answer: const RevealedAnswer(
        id: 'erling-haaland',
        name: 'Erling Haaland',
        category: 'football',
        birthplace: Birthplace(
          city: 'Leeds',
          country: 'United Kingdom',
          countryCode: 'GB',
          lat: 53.7975,
          lng: -1.5491,
        ),
        birthYear: 2000,
        surprise: true,
        funFactTr: 'Leeds.',
        funFactEn: 'Leeds.',
        attribution: ImageAttribution(
          author: 'Author',
          license: 'CC BY 4.0',
          sourceUrl: 'https://commons.wikimedia.org',
        ),
      ),
    );

    final share = buildEmojiShareText(
      title: 'Günlük #1',
      totalScore: 5000,
      maxScore: 5000,
      results: [res],
      challengeCode: 'AB12CD',
    );
    expect(share.contains('5.000 / 5.000'), true);
    expect(share.contains('🎯 12 km'), true);
    expect(share.contains('Leeds'), false);
    expect(share.contains('AB12CD'), true);
  });

  testWidgets('HomeScreen renders key game modes', (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1200, 4200);
    addTearDown(tester.view.reset);
    SharedPreferences.setMockInitialValues({});
    final prefs = LocalPrefsService();
    await prefs.init();
    final api = ApiService(() => 'http://127.0.0.1:39999');
    final duel = DuelSocketService(
      serverUrlGetter: () => 'http://127.0.0.1:39999',
      playerIdGetter: () => prefs.playerId,
      nicknameGetter: () => prefs.nickname,
    );

    await tester.pumpWidget(FaceGuessrApp(prefs: prefs, api: api, duel: duel));
    await tester.pump();

    expect(find.text('Pin Person'), findsOneWidget);
    expect(find.text('1v1 Doğum Yeri Düellosu'), findsOneWidget);
    expect(find.text('Günlük 5 Meydan Okuma'), findsOneWidget);
    expect(find.text('HEMEN OYNA (5 TUR)'), findsOneWidget);
    expect(find.textContaining('Hangi Dil?'), findsNWidgets(2));
    if (newYearSeason()) {
      expect(find.byType(SnowOverlay), findsOneWidget);
      await tester.tap(find.textContaining('🎄'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.byType(SnowOverlay), findsNothing);
      expect(prefs.festive, false);
    }
  });

  group('server contract', () {
    late List<http.Request> sent;
    late LocalPrefsService prefs;
    late ApiService api;

    http.Response ok(Object body) => http.Response.bytes(
        utf8.encode(jsonEncode(body)), 200,
        headers: {'content-type': 'application/json; charset=utf-8'});

    setUp(() async {
      SharedPreferences.setMockInitialValues({'player_id': 'p-legacy'});
      prefs = LocalPrefsService();
      await prefs.init();
      sent = [];
      api = ApiService(() => 'http://localhost', MockClient((req) async {
        sent.add(req);
        switch (req.url.path) {
          case '/api/identity':
            return ok({'playerId': 'signed', 'playerToken': 'signed.sig'});
          case '/api/daily/submit':
            return ok({'counted': true, 'totalScore': 1, 'leaderboard': []});
          case '/api/quiz/start':
            return ok({
              'sessionId': 's1',
              'round': {
                'roundIndex': 0,
                'durationSec': 15,
                'prompt': {'id': 'x', 'name': 'Test Person', 'category': 'football'},
                'hitKm': 500,
              },
            });
          case '/api/quiz/answer':
            final guess = jsonDecode(req.body)['guess'];
            final hit = guess != null && (guess['lat'] as num) > 45;
            return ok({
              'correct': hit,
              'timedOut': guess == null,
              'distanceKm': hit ? 12 : 4200,
              'gained': hit ? 1 : 0,
              'score': hit ? 1 : 0,
              'correctCount': hit ? 1 : 0,
              'lives': hit ? 3 : 0,
              'over': !hit,
              'answer': {
                'id': 'x',
                'name': 'Test Person',
                'birthplace': {'city': 'Köln', 'country': 'Germany', 'countryCode': 'DE', 'lat': 51, 'lng': 7},
              },
            });
        }
        return http.Response('{"error":"nope"}', 404);
      }));
    });

    test('daily submit fetches a signed identity and sends the play token', () async {
      expect(await api.submitDailyScore(prefs: prefs, playToken: 'tok'), true);
      expect(prefs.playerId, 'signed');
      final body = jsonDecode(sent.last.body) as Map<String, dynamic>;
      expect(body['playerToken'], 'signed.sig');
      expect(body['playToken'], 'tok');
      expect(body.containsKey('totalScore'), false);
      await api.submitDailyScore(prefs: prefs, playToken: 'tok');
      expect(sent.where((r) => r.url.path == '/api/identity').length, 1);
    });

    testWidgets('survival: right answer, then game over with a record', (tester) async {
      tester.view.physicalSize = const Size(1200, 2600);
      addTearDown(tester.view.reset);
      Future<void> settle() async {
        for (var i = 0; i < 5; i++) {
          await tester.pump(const Duration(milliseconds: 20));
        }
      }

      await tester.pumpWidget(MaterialApp(
          home: QuizScreen(mode: 'survival', api: api, prefs: prefs)));
      await settle();
      expect(find.text('Test Person'), findsOneWidget);
      expect(jsonDecode(sent.last.body)['pins'], true);
      Future<void> pin(LatLng p) async {
        tester
            .widget<InteractiveWorldMap>(find.byType(InteractiveWorldMap))
            .onPinChanged!(p);
        await settle();
        await tester.tap(find.text('TAHMİN ET'));
        await settle();
      }

      await pin(const LatLng(51, 7));
      expect(find.text('Doğru!'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());

      await tester.pumpWidget(MaterialApp(
          home: QuizScreen(mode: 'survival', api: api, prefs: prefs)));
      await settle();
      await pin(const LatLng(-30, 7));
      expect(find.text('Can gitti'), findsOneWidget);
      await tester.tap(find.text('Sonucu gör'));
      await settle();
      expect(find.text('Tekrar oyna'), findsOneWidget);
    });
  });

  group('phone layout', () {
    late LocalPrefsService prefs;
    late DuelSocketService duel;

    setUp(() async {
      VoiceButton.silent = true;
      SharedPreferences.setMockInitialValues({'player_id': 'a'});
      prefs = LocalPrefsService();
      await prefs.init();
      duel = DuelSocketService(
        serverUrlGetter: () => 'http://localhost',
        playerIdGetter: () => 'a',
        nicknameGetter: () => 'A',
      );
      duel.players = const [
        DuelPlayerState(id: 'a', nickname: 'Uzun Takma Ad', isGhost: false, hp: 6000, elo: 1000, lockedIn: false, totalScore: 0),
        DuelPlayerState(id: 'b', nickname: 'Rakip', isGhost: false, hp: 4200, elo: 1000, lockedIn: false, totalScore: 0),
      ];
    });

    Future<void> show(WidgetTester tester, Widget w) async {
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(MaterialApp(home: w));
      await tester.pump(const Duration(milliseconds: 300));
    }

    testWidgets('duel: Ters Oyna', (tester) async {
      duel.currentWho = DuelWho.fromJson({
        'birthplace': {'city': 'Köln', 'country': 'Germany', 'countryCode': 'DE', 'lat': 51, 'lng': 7},
        'birthYear': 1990,
        'faces': ['/1', '/2', '/3', '/4'],
      });
      duel.phase = DuelPhase.playing;
      await show(tester, DuelGameScreen(duel: duel, prefs: prefs));
      expect(find.byType(FaceTile), findsNWidgets(4));
      expect(find.textContaining('Köln, Almanya'), findsOneWidget);
      await tester.tap(find.byType(FaceTile).at(2));
      expect(duel.selfLocked, true);
      duel.lastRoundResult = DuelRoundResult.fromJson({
        'who': {'correctChoice': 1, 'names': ['W', 'X', 'Y', 'Z']},
        'results': [
          {'playerId': 'a', 'choice': 2, 'correct': false},
          {'playerId': 'b', 'choice': 1, 'correct': true, 'score': 2000},
        ],
      });
      duel.phase = DuelPhase.roundResult;
      duel.notifyListeners();
      await tester.pump(const Duration(seconds: 1));
      expect(find.text('X'), findsOneWidget);
      expect(find.textContaining('Sen: Yanlış'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('duel: Hangi Dil?', (tester) async {
      duel.currentVoiceUrl = '/api/voice/x';
      duel.phase = DuelPhase.playing;
      await show(tester, DuelGameScreen(duel: duel, prefs: prefs));
      expect(find.text('Hangi dili duyuyorsun?'), findsOneWidget);
      duel.lastRoundResult = DuelRoundResult.fromJson({
        'voice': {'language': 'es', 'countries': ['ES', 'AR', 'MX', 'CL', 'PE', 'CO'], 'spot': {'lat': 40, 'lng': -3}},
        'results': [
          {'playerId': 'a', 'guessLat': 41, 'guessLng': 29, 'correct': false, 'distanceKm': 2700, 'spot': {'lat': 40, 'lng': 0}},
          {'playerId': 'b', 'guessLat': 40, 'guessLng': -3, 'correct': true, 'score': 5000},
        ],
      });
      duel.phase = DuelPhase.roundResult;
      duel.notifyListeners();
      await tester.pump(const Duration(seconds: 1));
      expect(find.text('İspanyolca'), findsOneWidget);
      expect(find.textContaining('ve 2 ülke daha'), findsOneWidget);
      expect(find.textContaining('Google FLEURS'), findsOneWidget);
      expect(find.textContaining('Rakip: Doğru yer'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('solo: Hangi Dil?', (tester) async {
      final api = ApiService(() => 'http://localhost', MockClient((req) async {
        final body = switch (req.url.path) {
          '/api/identity' => {'playerId': 'a', 'playerToken': 'a.sig'},
          '/api/quiz/start' => {
              'sessionId': 's', 'totalRounds': 10,
              'round': {'roundIndex': 0, 'durationSec': 30, 'voiceUrl': '/api/voice/x'},
            },
          _ => {
              'correct': false, 'timedOut': false, 'distanceKm': 1500, 'gained': 1200,
              'score': 1200, 'correctCount': 0, 'over': false, 'language': 'sv',
              'countries': ['SE', 'FI'], 'spot': {'lat': 60, 'lng': 15},
            },
        };
        return http.Response.bytes(utf8.encode(jsonEncode(body)), 200);
      }));
      await show(tester, QuizScreen(mode: 'lang', api: api, prefs: prefs));
      tester.widget<InteractiveWorldMap>(find.byType(InteractiveWorldMap)).onPinChanged!(const LatLng(50, 10));
      await tester.pump();
      await tester.tap(find.text('TAHMİN ET'));
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('İsveççe'), findsOneWidget);
      expect(find.text('İsveç, Finlandiya'), findsOneWidget);
      expect(find.text('1.500 km · +1.200'), findsOneWidget);
      expect(tester.widget<InteractiveWorldMap>(find.byType(InteractiveWorldMap)).answerPin!.latitude, 60);
      await tester.pumpWidget(const SizedBox());
    });
  });

  test('duel rounds without a prompt or an answer can be read', () {
    final lang = DuelRoundResult.fromJson({
      'voice': {'language': 'sv', 'countries': ['SE', 'FI'], 'spot': {'lat': 60, 'lng': 15}},
      'results': [{'playerId': 'a', 'guessLat': 1, 'guessLng': 2, 'correct': false, 'spot': {'lat': 62, 'lng': 25}}],
    });
    expect(lang.answer, isNull);
    expect(lang.language, 'sv');
    expect(lang.results.single.spot!.latitude, 62);
    final who = DuelRoundResult.fromJson({
      'who': {'correctChoice': 2, 'names': ['a', 'b', 'c', 'd']},
      'results': [{'playerId': 'a', 'choice': 2, 'correct': true}],
    });
    expect(who.names[who.correctChoice!], 'c');
    expect(who.results.single.correct, true);
  });

  test('a server address without a scheme gets http', () {
    expect(AppConfig.normalizeUrl('192.168.1.5:3001'), 'http://192.168.1.5:3001');
  });

  test('New Year look follows the calendar', () {
    expect(newYearSeason(DateTime(2026, 11, 30)), false);
    expect(newYearSeason(DateTime(2027, 1, 10)), true);
    expect(newYearSeason(DateTime(2027, 1, 11)), false);
    expect(newYearLabel(DateTime(2026, 12, 24)), 'Yeni yıla 7 gün');
    expect(newYearLabel(DateTime(2027, 1, 1)), 'Mutlu yıllar 2027!');
  });

  test('categories mix like on the server', () {
    expect(toggleCategoryGroup('all', 'world_football'), 'world_football');
    expect(toggleCategoryGroup('world_football', 'tr_celeb'),
        'tr_celeb,world_football');
    expect(toggleCategoryGroup('tr_celeb', 'tr_celeb'), 'all');
    expect(toggleCategoryGroup('origin:football', 'hollywood'), 'origin:all');
    expect(toggleCategoryGroup('tr_il', 'tr_celeb'), 'tr_celeb');
  });

  test('roots answer pins the country nearest to the guess', () {
    final a = RevealedAnswer.fromJson({
      'id': 'x',
      'name': 'X',
      'birthplace': {'lat': 48.8, 'lng': 2.3, 'city': 'Paris'},
      'origins': [
        {'countryCode': 'CM', 'lat': 5.7, 'lng': 12.7},
        {'countryCode': 'DZ', 'lat': 28.2, 'lng': 2.6},
      ],
    });
    expect(a.placeLabel, 'Kamerun, Cezayir');
    expect(a.pin(const LatLng(30, 3)).latitude, 28.2);
    expect(a.pin().latitude, 5.7);
  });
}
