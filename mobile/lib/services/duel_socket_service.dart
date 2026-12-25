import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;
import '../config/app_config.dart';
import '../models/celebrity.dart';
import '../models/game_models.dart';

enum DuelPhase {
  idle,
  connecting,
  searching,
  waitingRoom,
  playing,
  roundResult,
  matchOver,
  error,
}

class DuelSocketService extends ChangeNotifier {
  final String Function() _serverUrlGetter;
  final String Function() _playerIdGetter;
  final String Function() _nicknameGetter;

  /// Fetches the signed identity before anything that needs it.
  final Future<void> Function()? ensureIdentity;
  final String Function()? playerTokenGetter;
  final Future<void> Function()? onIdentityRejected;

  io.Socket? _socket;
  Timer? _countdownTimer;

  DuelPhase phase = DuelPhase.idle;
  String? roomCode;
  String category = 'all';
  bool faceOnly = false;
  String? errorMessage;
  String? noticeMessage;

  List<DuelPlayerState> players = const [];
  /// Exactly one of these three is set while a round is open.
  PublicRoundPrompt? currentPrompt;
  String? currentVoiceUrl;
  DuelWho? currentWho;
  int roundIndex = 0;
  int roundNumber = 1;
  double damageMultiplier = 1.0;
  int durationSec = 20;
  int remainingSec = 20;
  bool selfLocked = false;
  bool opponentLocked = false;

  DuelRoundResult? lastRoundResult;
  String? winnerId;
  String? winnerNickname;
  Map<String, int> eloDeltaByPlayer = const {};
  Map<String, int> newEloByPlayer = const {};

  DuelSocketService({
    required this._serverUrlGetter,
    required this._playerIdGetter,
    required this._nicknameGetter,
    this.ensureIdentity,
    this.playerTokenGetter,
    this.onIdentityRejected,
  });

  String get myPlayerId => _playerIdGetter();

  bool get _inMatch =>
      phase == DuelPhase.playing || phase == DuelPhase.roundResult;

  Map<String, dynamic> get _who => {
        'playerId': myPlayerId,
        'playerToken': playerTokenGetter?.call() ?? '',
        'nickname': _nicknameGetter(),
      };

  Future<void> _withIdentity(VoidCallback then) async {
    phase = DuelPhase.connecting;
    errorMessage = null;
    notifyListeners();
    try {
      await ensureIdentity?.call();
    } catch (e) {
      phase = DuelPhase.error;
      errorMessage = e.toString();
      notifyListeners();
      return;
    }
    if (phase == DuelPhase.connecting) _ensureConnected(then); // not cancelled
  }

  DuelPlayerState? get selfPlayer {
    for (final p in players) {
      if (p.id == myPlayerId) return p;
    }
    return players.isNotEmpty ? players.first : null;
  }

  DuelPlayerState? get opponentPlayer {
    for (final p in players) {
      if (p.id != myPlayerId) return p;
    }
    return players.length > 1 ? players[1] : null;
  }

  void _ensureConnected(VoidCallback onReady) {
    final url = AppConfig.normalizeUrl(_serverUrlGetter());
    if (_socket != null && _socket!.connected) {
      onReady();
      return;
    }

    _disposeSocket();
    phase = DuelPhase.connecting;
    errorMessage = null;
    noticeMessage = null;
    notifyListeners();

    final socket = io.io(
      url,
      io.OptionBuilder()
          .setTransports(['websocket'])
          .disableAutoConnect()
          .enableForceNew()
          .setTimeout(6000)
          .build(),
    );
    _socket = socket;

    var fired = false;
    void triggerReady() {
      if (!fired) {
        fired = true;
        onReady();
      }
    }

    socket.onConnect((_) {
      if (_inMatch) {
        // Back after a dropped connection: the server holds the seat for 12 s.
        noticeMessage = null;
        socket.emit('duel:resume', {..._who, 'roomCode': roomCode});
        notifyListeners();
      } else {
        triggerReady();
      }
    });

    socket.onDisconnect((_) {
      if (_inMatch) {
        noticeMessage = 'Bağlantı koptu, yeniden bağlanıyor…';
        notifyListeners();
      }
    });

    socket.on('duel:opponent_connection', (data) {
      final map = Map<String, dynamic>.from(data as Map);
      if (map['playerId'] == myPlayerId) return;
      noticeMessage = map['connected'] == true
          ? null
          : 'Rakibin bağlantısı koptu, 12 saniye bekleniyor…';
      notifyListeners();
    });

    socket.onConnectError((_) {
      if (phase == DuelPhase.connecting || phase == DuelPhase.searching) {
        phase = DuelPhase.error;
        errorMessage =
            'Düello sunucusuna bağlanılamadı ($url). Ayarlar\'dan adresi kontrol et.';
        notifyListeners();
      }
    });

    socket.on('duel:searching', (data) {
      phase = DuelPhase.searching;
      notifyListeners();
    });

    socket.on('duel:queue_cancelled', (_) {
      phase = DuelPhase.idle;
      notifyListeners();
    });

    socket.on('duel:room_created', (data) {
      final map = Map<String, dynamic>.from(data as Map);
      roomCode = map['roomCode'] as String?;
      category = (map['category'] ?? 'all') as String;
      faceOnly = map['faceOnly'] == true;
      players = ((map['players'] as List?) ?? const [])
          .map((e) => DuelPlayerState.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      phase = DuelPhase.waitingRoom;
      notifyListeners();
    });

    socket.on('duel:match_started', (data) {
      final map = Map<String, dynamic>.from(data as Map);
      roomCode = map['roomCode'] as String?;
      category = (map['category'] ?? 'all') as String;
      faceOnly = map['faceOnly'] == true;
      players = ((map['players'] as List?) ?? const [])
          .map((e) => DuelPlayerState.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      lastRoundResult = null;
      winnerId = null;
      winnerNickname = null;
      eloDeltaByPlayer = const {};
      newEloByPlayer = const {};
      noticeMessage = null;
      notifyListeners();
    });

    socket.on('duel:round_start', (data) {
      final map = Map<String, dynamic>.from(data as Map);
      roomCode = map['roomCode'] as String?;
      roundIndex = (map['roundIndex'] as num?)?.toInt() ?? 0;
      roundNumber = (map['roundNumber'] as num?)?.toInt() ?? (roundIndex + 1);
      damageMultiplier = (map['multiplier'] as num?)?.toDouble() ?? 1.0;
      durationSec = (map['durationSec'] as num?)?.toInt() ?? 20;
      remainingSec = durationSec;
      currentPrompt = map['prompt'] == null
          ? null
          : PublicRoundPrompt.fromJson(
              Map<String, dynamic>.from(map['prompt'] as Map));
      currentVoiceUrl = map['voiceUrl'] as String?;
      currentWho = map['who'] == null
          ? null
          : DuelWho.fromJson(Map<String, dynamic>.from(map['who'] as Map));
      players = ((map['players'] as List?) ?? const [])
          .map((e) => DuelPlayerState.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      selfLocked = map['selfLocked'] == true;
      opponentLocked = false;
      lastRoundResult = null;
      phase = DuelPhase.playing;
      _startCountdown();
      notifyListeners();
    });

    socket.on('duel:opponent_locked', (data) {
      final map = Map<String, dynamic>.from(data as Map);
      if (map['playerId'] != myPlayerId) {
        opponentLocked = true;
        notifyListeners();
      }
    });

    socket.on('duel:round_result', (data) {
      _stopCountdown();
      final map = Map<String, dynamic>.from(data as Map);
      lastRoundResult = DuelRoundResult.fromJson(map);
      players = lastRoundResult!.players;
      phase = DuelPhase.roundResult;
      notifyListeners();
    });

    socket.on('duel:match_over', (data) {
      _stopCountdown();
      final map = Map<String, dynamic>.from(data as Map);
      winnerId = map['winnerId'] as String?;
      winnerNickname = map['winnerNickname'] as String?;
      players = ((map['players'] as List?) ?? const [])
          .map((e) => DuelPlayerState.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      final rawElo = map['eloChanges'] as Map? ?? const {};
      final deltas = <String, int>{};
      final news = <String, int>{};
      rawElo.forEach((k, v) {
        final m = Map<String, dynamic>.from(v as Map);
        deltas[k.toString()] = (m['delta'] as num?)?.toInt() ?? 0;
        news[k.toString()] = (m['newElo'] as num?)?.toInt() ?? 1000;
      });
      eloDeltaByPlayer = deltas;
      newEloByPlayer = news;
      phase = DuelPhase.matchOver;
      notifyListeners();
    });

    socket.on('duel:opponent_left', (data) {
      final map = Map<String, dynamic>.from(data as Map);
      noticeMessage = map['message'] as String? ?? 'Rakip oyundan ayrıldı.';
      notifyListeners();
    });

    socket.on('duel:error', (data) {
      final map = Map<String, dynamic>.from(data as Map);
      errorMessage = map['message'] as String? ?? 'Beklenmeyen bir hata oluştu.';
      if (map['code'] == 'INVALID_IDENTITY') {
        errorMessage = 'Kimliğin yenilendi, lütfen tekrar dene.';
        onIdentityRejected?.call();
      }
      phase = DuelPhase.error;
      notifyListeners();
    });

    socket.connect();
  }

  void _startCountdown() {
    _stopCountdown();
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (remainingSec <= 1) {
        remainingSec = 0;
        timer.cancel();
      } else {
        remainingSec -= 1;
      }
      notifyListeners();
    });
  }

  void _stopCountdown() {
    _countdownTimer?.cancel();
    _countdownTimer = null;
  }

  void startQuickMatch({required String category, required bool faceOnly}) {
    this.category = category;
    this.faceOnly = faceOnly;
    _withIdentity(() {
      _socket?.emit('duel:queue', {
        ..._who,
        'category': category,
        'faceOnly': faceOnly,
      });
    });
  }

  void cancelSearch() {
    _socket?.emit('duel:cancel_queue');
    phase = DuelPhase.idle;
    notifyListeners();
  }

  void createPrivateRoom({required String category, required bool faceOnly}) {
    this.category = category;
    this.faceOnly = faceOnly;
    _withIdentity(() {
      _socket?.emit('duel:create_room', {
        ..._who,
        'category': category,
        'faceOnly': faceOnly,
      });
    });
  }

  void joinPrivateRoom(String code) {
    final normalized = code.trim().toUpperCase();
    _withIdentity(() {
      _socket?.emit('duel:join_room', {
        'roomCode': normalized,
        'allModes': true,
        ..._who,
      });
    });
  }

  void submitGuess({required double lat, required double lng}) =>
      _submit({'lat': lat, 'lng': lng});

  void submitChoice(int choice) => _submit({'choice': choice});

  void _submit(Map<String, dynamic> guess) {
    if (selfLocked || phase != DuelPhase.playing) return;
    selfLocked = true;
    _socket?.emit('duel:submit_guess', guess);
    notifyListeners();
  }

  void readyForNextRound() {
    _socket?.emit('duel:next_round', {'roomCode': roomCode});
  }

  void leaveMatch() {
    _stopCountdown();
    _socket?.emit('duel:leave');
    phase = DuelPhase.idle;
    roomCode = null;
    currentPrompt = null;
    currentVoiceUrl = null;
    currentWho = null;
    lastRoundResult = null;
    noticeMessage = null;
    errorMessage = null;
    notifyListeners();
  }

  void _disposeSocket() {
    _stopCountdown();
    if (_socket != null) {
      _socket!.clearListeners();
      _socket!.dispose();
      _socket = null;
    }
  }

  @override
  void dispose() {
    _disposeSocket();
    super.dispose();
  }
}
