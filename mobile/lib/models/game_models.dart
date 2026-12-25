import 'package:latlong2/latlong.dart';
import 'celebrity.dart';

LatLng? _spot(dynamic j) => j is Map
    ? LatLng((j['lat'] as num).toDouble(), (j['lng'] as num).toDouble())
    : null;

enum SoloModeKind { solo, daily, challenge }

class SoloSessionData {
  final SoloModeKind kind;
  final String? sessionId;
  final String? dateKey;
  final String? playToken;
  final int? puzzleNumber;
  final String? challengeCode;
  final String? creatorNickname;
  final int? creatorScore;
  final String category;
  final bool faceOnly;
  final List<PublicRoundPrompt> rounds;

  const SoloSessionData({
    required this.kind,
    this.sessionId,
    this.dateKey,
    this.playToken,
    this.puzzleNumber,
    this.challengeCode,
    this.creatorNickname,
    this.creatorScore,
    required this.category,
    required this.faceOnly,
    required this.rounds,
  });
}

class DailyLeaderboardEntry {
  final String playerId;
  final String nickname;
  final String dateKey;
  final int totalScore;
  final double avgDistanceKm;

  const DailyLeaderboardEntry({
    required this.playerId,
    required this.nickname,
    required this.dateKey,
    required this.totalScore,
    required this.avgDistanceKm,
  });

  factory DailyLeaderboardEntry.fromJson(Map<String, dynamic> json) =>
      DailyLeaderboardEntry(
        playerId: (json['playerId'] ?? '') as String,
        nickname: (json['nickname'] ?? 'Player') as String,
        dateKey: (json['dateKey'] ?? '') as String,
        totalScore: (json['totalScore'] as num?)?.toInt() ?? 0,
        avgDistanceKm: (json['avgDistanceKm'] as num?)?.toDouble() ?? 0,
      );
}

class EloLeaderboardEntry {
  final String playerId;
  final String nickname;
  final int elo;
  final int wins;
  final int losses;

  const EloLeaderboardEntry({
    required this.playerId,
    required this.nickname,
    required this.elo,
    required this.wins,
    required this.losses,
  });

  factory EloLeaderboardEntry.fromJson(Map<String, dynamic> json) =>
      EloLeaderboardEntry(
        playerId: (json['playerId'] ?? '') as String,
        nickname: (json['nickname'] ?? 'Player') as String,
        elo: (json['elo'] as num?)?.toInt() ?? 1000,
        wins: (json['wins'] as num?)?.toInt() ?? 0,
        losses: (json['losses'] as num?)?.toInt() ?? 0,
      );
}

class DuelPlayerState {
  final String id;
  final String nickname;
  final bool isGhost;
  final int hp;
  final int elo;
  final bool lockedIn;
  final int totalScore;
  final int roundsWon;
  final double totalDistanceKm;

  const DuelPlayerState({
    required this.id,
    required this.nickname,
    required this.isGhost,
    required this.hp,
    required this.elo,
    required this.lockedIn,
    required this.totalScore,
    this.roundsWon = 0,
    this.totalDistanceKm = 0,
  });

  factory DuelPlayerState.fromJson(Map<String, dynamic> json) =>
      DuelPlayerState(
        id: (json['id'] ?? '') as String,
        nickname: (json['nickname'] ?? 'Player') as String,
        isGhost: json['isGhost'] == true,
        hp: (json['hp'] as num?)?.toInt() ?? 6000,
        elo: (json['elo'] as num?)?.toInt() ?? 1000,
        lockedIn: json['lockedIn'] == true,
        totalScore: (json['totalScore'] as num?)?.toInt() ?? 0,
        roundsWon: (json['roundsWon'] as num?)?.toInt() ?? 0,
        totalDistanceKm: (json['totalDistanceKm'] as num?)?.toDouble() ?? 0,
      );
}

class DuelPlayerRoundResult {
  final String playerId;
  final String nickname;
  final bool isGhost;
  final double? guessLat;
  final double? guessLng;
  final double distanceKm;
  final int score;
  final bool bullseye;
  final int damageTaken;
  final bool timedOut;

  /// Only in the language and face modes.
  final int? choice;
  final bool? correct;
  final LatLng? spot;

  const DuelPlayerRoundResult({
    required this.playerId,
    required this.nickname,
    required this.isGhost,
    this.guessLat,
    this.guessLng,
    required this.distanceKm,
    required this.score,
    required this.bullseye,
    required this.damageTaken,
    required this.timedOut,
    this.choice,
    this.correct,
    this.spot,
  });

  factory DuelPlayerRoundResult.fromJson(Map<String, dynamic> json) =>
      DuelPlayerRoundResult(
        playerId: (json['playerId'] ?? '') as String,
        nickname: (json['nickname'] ?? 'Player') as String,
        isGhost: json['isGhost'] == true,
        guessLat: (json['guessLat'] as num?)?.toDouble(),
        guessLng: (json['guessLng'] as num?)?.toDouble(),
        distanceKm: (json['distanceKm'] as num?)?.toDouble() ?? 0,
        score: (json['score'] as num?)?.toInt() ?? 0,
        bullseye: json['bullseye'] == true,
        damageTaken: (json['damageTaken'] as num?)?.toInt() ?? 0,
        timedOut: json['timedOut'] == true,
        choice: (json['choice'] as num?)?.toInt(),
        correct: json['correct'] as bool?,
        spot: _spot(json['spot']),
      );
}

/// Ters Oyna in a duel: a birthplace and four unnamed faces.
class DuelWho {
  final Birthplace birthplace;
  final int birthYear;
  final List<String> faces;
  const DuelWho(this.birthplace, this.birthYear, this.faces);

  factory DuelWho.fromJson(Map<String, dynamic> json) => DuelWho(
        Birthplace.fromJson(json['birthplace'] as Map<String, dynamic>),
        (json['birthYear'] as num?)?.toInt() ?? 0,
        [for (final f in (json['faces'] as List?) ?? const []) (f ?? '') as String],
      );
}

class DuelRoundResult {
  final int roundIndex;
  final double multiplier;
  final int damageDealt;
  /// Null in the language mode.
  final RevealedAnswer? answer;
  final String? language;
  final List<String> countries;
  final LatLng? languageSpot;
  final int? correctChoice;
  final List<String> names;
  final List<DuelPlayerRoundResult> results;
  final List<DuelPlayerState> players;
  final bool matchEnded;

  const DuelRoundResult({
    required this.roundIndex,
    required this.multiplier,
    required this.damageDealt,
    this.answer,
    this.language,
    this.countries = const [],
    this.languageSpot,
    this.correctChoice,
    this.names = const [],
    required this.results,
    required this.players,
    required this.matchEnded,
  });

  factory DuelRoundResult.fromJson(Map<String, dynamic> json) =>
      DuelRoundResult(
        roundIndex: (json['roundIndex'] as num?)?.toInt() ?? 0,
        multiplier: (json['multiplier'] as num?)?.toDouble() ?? 1.0,
        damageDealt: (json['damageDealt'] as num?)?.toInt() ?? 0,
        answer: json['answer'] == null
            ? null
            : RevealedAnswer.fromJson(json['answer'] as Map<String, dynamic>),
        language: json['voice']?['language'] as String?,
        countries: ((json['voice']?['countries'] as List?) ?? const []).cast<String>(),
        languageSpot: _spot(json['voice']?['spot']),
        correctChoice: (json['who']?['correctChoice'] as num?)?.toInt(),
        names: ((json['who']?['names'] as List?) ?? const []).cast<String>(),
        results: ((json['results'] as List?) ?? const [])
            .map((e) => DuelPlayerRoundResult.fromJson(e as Map<String, dynamic>))
            .toList(),
        players: ((json['players'] as List?) ?? const [])
            .map((e) => DuelPlayerState.fromJson(e as Map<String, dynamic>))
            .toList(),
        matchEnded: json['matchEnded'] == true,
      );
}

class ServerHealth {
  final bool ok;
  final int celebritiesCount;
  final int footballCount;
  final int hollywoodCount;
  final String storage;

  const ServerHealth({
    required this.ok,
    required this.celebritiesCount,
    required this.footballCount,
    required this.hollywoodCount,
    required this.storage,
  });

  factory ServerHealth.fromJson(Map<String, dynamic> json) => ServerHealth(
        ok: json['ok'] == true,
        celebritiesCount: (json['celebritiesCount'] as num?)?.toInt() ?? 0,
        footballCount: (json['footballCount'] as num?)?.toInt() ?? 0,
        hollywoodCount: (json['hollywoodCount'] as num?)?.toInt() ?? 0,
        storage: (json['storage'] ?? 'local') as String,
      );
}

String formatDistanceKm(double km) {
  if (km < 1) return '<1 km';
  if (km < 100) return '${km.round()} km';
  final rounded = km.round().toString();
  final buf = StringBuffer();
  for (var i = 0; i < rounded.length; i++) {
    final posFromEnd = rounded.length - i;
    buf.write(rounded[i]);
    if (posFromEnd > 1 && posFromEnd % 3 == 1) buf.write('.');
  }
  return '${buf.toString()} km';
}

String formatNumber(int n) {
  final s = n.toString();
  final buf = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    final posFromEnd = s.length - i;
    buf.write(s[i]);
    if (posFromEnd > 1 && posFromEnd % 3 == 1) buf.write('.');
  }
  return buf.toString();
}

class QuizRound {
  final int roundIndex;
  final int durationSec;
  final PublicRoundPrompt? prompt;
  final int hitKm;
  final String? voiceUrl;
  final Birthplace? birthplace;
  final int? birthYear;
  final List<String> faces;

  const QuizRound({
    required this.roundIndex,
    required this.durationSec,
    this.prompt,
    this.hitKm = 500,
    this.voiceUrl,
    this.birthplace,
    this.birthYear,
    this.faces = const [],
  });

  factory QuizRound.fromJson(Map<String, dynamic> json) => QuizRound(
        roundIndex: (json['roundIndex'] as num).toInt(),
        durationSec: (json['durationSec'] as num).toInt(),
        prompt: json['prompt'] == null
            ? null
            : PublicRoundPrompt.fromJson(json['prompt'] as Map<String, dynamic>),
        hitKm: (json['hitKm'] as num?)?.toInt() ?? 500,
        voiceUrl: json['voiceUrl'] as String?,
        birthplace: json['birthplace'] == null
            ? null
            : Birthplace.fromJson(json['birthplace'] as Map<String, dynamic>),
        birthYear: (json['birthYear'] as num?)?.toInt(),
        faces: ((json['faces'] as List?) ?? const [])
            .map((e) => (e ?? '') as String)
            .toList(),
      );
}

class QuizStart {
  final String sessionId;
  final int? totalRounds;
  final QuizRound round;
  const QuizStart({required this.sessionId, this.totalRounds, required this.round});
}

class QuizResult {
  final bool correct;
  final bool timedOut;
  final int? correctChoice;
  final int gained;
  final int score;
  final int correctCount;
  final int? lives;
  final bool over;
  final RevealedAnswer? answer;
  final List<String> names;
  final double? distanceKm;
  final String? language;
  final List<String> countries;
  final LatLng? spot;

  const QuizResult({
    required this.correct,
    required this.timedOut,
    this.correctChoice,
    this.gained = 0,
    required this.score,
    required this.correctCount,
    this.lives,
    required this.over,
    this.answer,
    this.names = const [],
    this.distanceKm,
    this.language,
    this.countries = const [],
    this.spot,
  });

  factory QuizResult.fromJson(Map<String, dynamic> json) => QuizResult(
        correct: json['correct'] == true,
        timedOut: json['timedOut'] == true,
        correctChoice: (json['correctChoice'] as num?)?.toInt(),
        gained: (json['gained'] as num?)?.toInt() ?? 0,
        score: (json['score'] as num).toInt(),
        correctCount: (json['correctCount'] as num).toInt(),
        lives: (json['lives'] as num?)?.toInt(),
        over: json['over'] == true,
        answer: json['answer'] == null
            ? null
            : RevealedAnswer.fromJson(json['answer'] as Map<String, dynamic>),
        names: ((json['names'] as List?) ?? const []).cast<String>(),
        distanceKm: (json['distanceKm'] as num?)?.toDouble(),
        language: json['language'] as String?,
        countries: ((json['countries'] as List?) ?? const []).cast<String>(),
        spot: _spot(json['spot']),
      );
}
