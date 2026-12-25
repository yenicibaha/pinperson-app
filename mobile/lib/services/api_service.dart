import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';
import '../models/celebrity.dart';
import '../models/game_models.dart';
import 'local_prefs_service.dart';

class ApiException implements Exception {
  final String message;
  const ApiException(this.message);
  @override
  String toString() => message;
}

class ApiService {
  final String Function() _baseUrlGetter;
  final http.Client _client;

  ApiService(this._baseUrlGetter, [http.Client? client])
      : _client = client ?? http.Client();

  String get _baseUrl => AppConfig.normalizeUrl(_baseUrlGetter());

  Uri _uri(String path, [Map<String, String>? query]) {
    final full = '$_baseUrl$path';
    final parsed = Uri.parse(full);
    return query == null ? parsed : parsed.replace(queryParameters: query);
  }

  Future<Map<String, dynamic>> _getJson(String path,
      {Map<String, String>? query, Duration timeout = const Duration(seconds: 8)}) async {
    try {
      final res = await _client.get(_uri(path, query)).timeout(timeout);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        return jsonDecode(res.body) as Map<String, dynamic>;
      }
      throw ApiException(_extractError(res.body, res.statusCode));
    } on ApiException {
      rethrow;
    } catch (_) {
      throw ApiException(
        'Sunucuya bağlanılamadı ($_baseUrl). Ayarlar\'dan sunucu adresini kontrol et.',
      );
    }
  }

  Future<Map<String, dynamic>> _postJson(String path, Map<String, dynamic> body,
      {Duration timeout = const Duration(seconds: 8)}) async {
    try {
      final res = await _client
          .post(
            _uri(path),
            headers: const {'Content-Type': 'application/json'},
            body: jsonEncode(body),
          )
          .timeout(timeout);
      if (res.statusCode >= 200 && res.statusCode < 300) {
        return jsonDecode(res.body) as Map<String, dynamic>;
      }
      throw ApiException(_extractError(res.body, res.statusCode));
    } on ApiException {
      rethrow;
    } catch (_) {
      throw ApiException(
        'Sunucuya bağlanılamadı ($_baseUrl). Ayarlar\'dan sunucu adresini kontrol et.',
      );
    }
  }

  String _extractError(String body, int status) {
    try {
      final data = jsonDecode(body) as Map<String, dynamic>;
      final err = data['error'] ?? data['message'];
      if (err is String && err.isNotEmpty) return err;
    } catch (_) {}
    return 'Sunucu hatası ($status)';
  }

  Future<ServerHealth> checkHealth() async {
    final data = await _getJson('/health', timeout: const Duration(seconds: 5));
    return ServerHealth.fromJson(data);
  }

  Future<void>? _identityInFlight;

  /// Makes sure [prefs] holds an id signed by the server. Leaderboards, duels
  /// and records need it; it throws [ApiException] when the server is away.
  Future<void> ensureIdentity(LocalPrefsService prefs) {
    if (prefs.playerToken.isNotEmpty) return Future.value();
    return _identityInFlight ??= _postJson('/api/identity', const {})
        .then((d) => prefs.setIdentity(
            d['playerId'] as String, d['playerToken'] as String))
        .whenComplete(() => _identityInFlight = null);
  }

  Future<void> deleteMe(LocalPrefsService prefs) => _postJson('/api/me/delete', {
        'playerId': prefs.playerId,
        'playerToken': prefs.playerToken,
      });

  Future<QuizStart> startQuiz(String mode, LocalPrefsService prefs) async {
    final d = await _postJson('/api/quiz/start', {
      'mode': mode,
      'pins': true,
      'playerId': prefs.playerId,
      'playerToken': prefs.playerToken,
      'nickname': prefs.nickname,
    });
    return QuizStart(
      sessionId: d['sessionId'] as String,
      totalRounds: (d['totalRounds'] as num?)?.toInt(),
      round: QuizRound.fromJson(d['round'] as Map<String, dynamic>),
    );
  }

  Future<QuizResult> answerQuiz(
          String sessionId, int roundIndex, Map<String, dynamic> answer) async =>
      QuizResult.fromJson(await _postJson('/api/quiz/answer', {
        'sessionId': sessionId,
        'roundIndex': roundIndex,
        ...answer,
      }));

  Future<QuizRound> nextQuizRound(String sessionId) async => QuizRound.fromJson(
      await _postJson('/api/quiz/next', {'sessionId': sessionId}));

  Future<SoloSessionData> startSolo({
    required String category,
    required bool faceOnly,
    LocalPrefsService? prefs,
    int count = 5,
  }) async {
    final data = await _postJson('/api/solo/start', {
      // Lets the server skip people this player already had, in any mode.
      if (prefs != null && prefs.playerToken.isNotEmpty) ...{
        'playerId': prefs.playerId,
        'playerToken': prefs.playerToken,
      },
      'category': category,
      'faceOnly': faceOnly,
      'count': count,
    });
    return SoloSessionData(
      kind: SoloModeKind.solo,
      sessionId: data['sessionId'] as String,
      category: category,
      faceOnly: faceOnly,
      rounds: ((data['rounds'] as List?) ?? const [])
          .map((e) => PublicRoundPrompt.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<GuessResult> submitSoloGuess({
    required String sessionId,
    required int roundIndex,
    required double lat,
    required double lng,
  }) async {
    final data = await _postJson('/api/solo/guess', {
      'sessionId': sessionId,
      'roundIndex': roundIndex,
      'lat': lat,
      'lng': lng,
    });
    return GuessResult.fromJson(data);
  }

  Future<SoloSessionData> fetchDaily({bool faceOnly = false}) async {
    final data = await _getJson('/api/daily', query: {'faceOnly': '$faceOnly'});
    return SoloSessionData(
      kind: SoloModeKind.daily,
      dateKey: data['dateKey'] as String,
      playToken: data['playToken'] as String?,
      puzzleNumber: (data['puzzleNumber'] as num?)?.toInt() ?? 1,
      category: 'all',
      faceOnly: data['faceOnly'] == true,
      rounds: ((data['rounds'] as List?) ?? const [])
          .map((e) => PublicRoundPrompt.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<GuessResult> submitDailyGuess({
    required String playToken,
    required int roundIndex,
    required double lat,
    required double lng,
  }) async {
    final data = await _postJson('/api/daily/guess', {
      'playToken': playToken,
      'roundIndex': roundIndex,
      'lat': lat,
      'lng': lng,
    });
    return GuessResult.fromJson(data);
  }

  /// The server adds up the score itself. Returns false when an earlier play of
  /// the same daily already counted.
  Future<bool> submitDailyScore({
    required LocalPrefsService prefs,
    required String playToken,
  }) async {
    await ensureIdentity(prefs);
    final data = await _postJson('/api/daily/submit', {
      'playerId': prefs.playerId,
      'playerToken': prefs.playerToken,
      'nickname': prefs.nickname,
      'playToken': playToken,
    });
    return data['counted'] == true;
  }

  Future<String> createChallenge({
    required String category,
    required bool faceOnly,
    required String creatorNickname,
    int? creatorScore,
    List<String>? celebrityIds,
  }) async {
    final body = <String, dynamic>{
      'category': category,
      'faceOnly': faceOnly,
      'creatorNickname': creatorNickname,
    };
    if (creatorScore != null) body['creatorScore'] = creatorScore;
    if (celebrityIds != null && celebrityIds.length == 5) {
      body['celebrityIds'] = celebrityIds;
    }
    final data = await _postJson('/api/challenge/create', body);
    return data['code'] as String;
  }

  Future<SoloSessionData> joinChallenge(String code) async {
    final normalized = code.trim().toUpperCase();
    final data = await _getJson('/api/challenge/$normalized');
    return SoloSessionData(
      kind: SoloModeKind.challenge,
      challengeCode: data['code'] as String,
      creatorNickname: data['creatorNickname'] as String?,
      creatorScore: (data['creatorScore'] as num?)?.toInt(),
      category: (data['category'] ?? 'all') as String,
      faceOnly: data['faceOnly'] == true,
      rounds: ((data['rounds'] as List?) ?? const [])
          .map((e) => PublicRoundPrompt.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<GuessResult> submitChallengeGuess({
    required String code,
    required int roundIndex,
    required double lat,
    required double lng,
  }) async {
    final data = await _postJson('/api/challenge/$code/guess', {
      'roundIndex': roundIndex,
      'lat': lat,
      'lng': lng,
    });
    return GuessResult.fromJson(data);
  }

  Future<({
    String dateKey,
    List<DailyLeaderboardEntry> daily,
    List<EloLeaderboardEntry> elo,
  })> fetchLeaderboards() async {
    final data = await _getJson('/api/leaderboard');
    return (
      dateKey: (data['dateKey'] ?? '') as String,
      daily: ((data['daily'] as List?) ?? const [])
          .map((e) => DailyLeaderboardEntry.fromJson(e as Map<String, dynamic>))
          .toList(),
      elo: ((data['elo'] as List?) ?? const [])
          .map((e) => EloLeaderboardEntry.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<List<CreditEntry>> fetchCredits() async {
    final data = await _getJson('/api/credits');
    return ((data['credits'] as List?) ?? const [])
        .map((e) => CreditEntry.fromJson(e as Map<String, dynamic>))
        .toList();
  }
}
