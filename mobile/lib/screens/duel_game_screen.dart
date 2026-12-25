import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:latlong2/latlong.dart';
import '../config/app_config.dart';
import '../models/country_names.dart';
import '../models/game_models.dart';
import '../services/duel_socket_service.dart';
import '../services/local_prefs_service.dart';
import '../theme/app_theme.dart';
import '../widgets/bump_button.dart';
import '../widgets/celebration_overlay.dart';
import '../widgets/face_tile.dart';
import '../widgets/hp_duel_header.dart';
import '../widgets/interactive_world_map.dart';
import '../widgets/portrait_card.dart';
import '../widgets/voice_button.dart';

class DuelGameScreen extends StatefulWidget {
  final DuelSocketService duel;
  final LocalPrefsService prefs;

  const DuelGameScreen({
    super.key,
    required this.duel,
    required this.prefs,
  });

  @override
  State<DuelGameScreen> createState() => _DuelGameScreenState();
}

class _DuelGameScreenState extends State<DuelGameScreen> {
  LatLng? _selectedPin;
  int? _choice;
  int _lastRoundIndex = -1;
  int _shakeKey = 0;
  int _confettiKey = 0;
  int _lastResultRoundHandled = -1;
  final List<(int, String)> _floatingStickers = [];
  int _stickerSeq = 0;

  static const _quickReactions = ['🔥', '🤯', '😎', '👏'];

  @override
  void initState() {
    super.initState();
    widget.duel.addListener(_onDuelUpdate);
  }

  @override
  void dispose() {
    widget.duel.removeListener(_onDuelUpdate);
    super.dispose();
  }

  void _onDuelUpdate() {
    if (!mounted) return;
    final duel = widget.duel;
    if (duel.phase == DuelPhase.playing && duel.roundIndex != _lastRoundIndex) {
      _lastRoundIndex = duel.roundIndex;
      _selectedPin = null;
      _choice = null;
    }

    // A pin that is already on the map counts when the time runs out.
    if (duel.phase == DuelPhase.playing &&
        duel.remainingSec == 0 &&
        _selectedPin != null &&
        !duel.selfLocked) {
      _lockGuess();
      return;
    }

    if (duel.phase == DuelPhase.roundResult &&
        duel.lastRoundResult != null &&
        duel.lastRoundResult!.roundIndex != _lastResultRoundHandled) {
      _lastResultRoundHandled = duel.lastRoundResult!.roundIndex;
      final myId = duel.myPlayerId;
      for (final r in duel.lastRoundResult!.results) {
        if (r.playerId == myId) {
          if (r.damageTaken > 0) {
            HapticFeedback.heavyImpact();
            _shakeKey += 1;
          } else if (duel.lastRoundResult!.damageDealt > 0 || r.bullseye) {
            HapticFeedback.mediumImpact();
            _confettiKey += 1;
          }
          final answer = duel.lastRoundResult!.answer;
          if (answer != null &&
              duel.currentWho == null &&
              !r.timedOut &&
              r.distanceKm <= 600 &&
              !answer.isOrigin) {
            widget.prefs
                .recordDiscoveredCountry(answer.birthplace.countryCode);
          }
        }
      }
    }

    if (duel.phase == DuelPhase.matchOver && duel.winnerId == duel.myPlayerId) {
      HapticFeedback.heavyImpact();
      _confettiKey += 1;
    }

    setState(() {});
  }

  void _triggerSticker(String emoji) {
    HapticFeedback.lightImpact();
    final id = ++_stickerSeq;
    setState(() => _floatingStickers.add((id, emoji)));
  }

  void _lockGuess() {
    if (_selectedPin == null || widget.duel.selfLocked) return;
    HapticFeedback.mediumImpact();
    widget.duel.submitGuess(
      lat: _selectedPin!.latitude,
      lng: _selectedPin!.longitude,
    );
  }

  void _pickFace(int i) {
    if (widget.duel.selfLocked || widget.duel.phase != DuelPhase.playing) return;
    HapticFeedback.mediumImpact();
    setState(() => _choice = i);
    widget.duel.submitChoice(i);
  }

  Color _faceEdge(int i, DuelRoundResult? result) {
    if (result == null) return _choice == i ? Colors.white : AppColors.border;
    if (i == result.correctChoice) return AppColors.primary;
    return _choice == i ? AppColors.danger : AppColors.border;
  }

  Widget _faces(DuelWho who, DuelRoundResult? result) {
    Widget tile(int i) => Expanded(
          child: FaceTile(
            serverUrl: widget.prefs.serverUrl,
            path: who.faces[i],
            index: i,
            name: result?.names.elementAtOrNull(i),
            edge: _faceEdge(i, result),
            onTap: () => _pickFace(i),
          ),
        );
    return Column(
      children: [
        for (var row = 0; row < 4; row += 2) ...[
          if (row > 0) const SizedBox(height: 8),
          Expanded(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [tile(row), const SizedBox(width: 8), tile(row + 1)],
            ),
          ),
        ],
      ],
    );
  }

  Future<bool> _confirmLeave() async {
    if (widget.duel.phase == DuelPhase.matchOver) {
      widget.duel.leaveMatch();
      return true;
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        backgroundColor: AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
        title: const Text('Düellodan çıkılsın mı?'),
        content: const Text('Çıkarsan maçı hükmen kaybedebilirsin.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Vazgeç'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.danger),
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Çık', style: TextStyle(color: Colors.white)),
          ),
        ],
      ),
    );
    if (ok == true) {
      widget.duel.leaveMatch();
      return true;
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final duel = widget.duel;
    if (duel.phase == DuelPhase.matchOver) {
      return _buildMatchOver(duel);
    }

    final result = duel.lastRoundResult;
    final myId = duel.myPlayerId;
    DuelPlayerRoundResult? myRes;
    DuelPlayerRoundResult? oppRes;
    if (result != null) {
      for (final r in result.results) {
        if (r.playerId == myId) {
          myRes = r;
        } else {
          oppRes = r;
        }
      }
    }

    final oppPin = (oppRes?.guessLat != null && oppRes?.guessLng != null)
        ? LatLng(oppRes!.guessLat!, oppRes.guessLng!)
        : null;
    final myPin = (myRes?.guessLat != null && myRes?.guessLng != null)
        ? LatLng(myRes!.guessLat!, myRes.guessLng!)
        : _selectedPin;
    final who = duel.currentWho;
    final voiceUrl = duel.currentVoiceUrl;
    final ansPin = who != null
        ? LatLng(who.birthplace.lat, who.birthplace.lng)
        : voiceUrl != null
            // A hit needs no second pin.
            ? (result == null || myRes?.correct == true
                ? null
                : myRes?.spot ?? result.languageSpot)
            : result?.answer?.pin(myPin);

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final leave = await _confirmLeave();
        if (leave && context.mounted) Navigator.of(context).pop();
      },
      child: Scaffold(
        body: Stack(
          children: [
            ShakeWidget(
              shakeKey: _shakeKey,
              child: SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
                  child: Column(
                    children: [
                      Row(
                        children: [
                          IconButton(
                            visualDensity: VisualDensity.compact,
                            onPressed: () async {
                              final leave = await _confirmLeave();
                              if (leave && context.mounted) {
                                Navigator.of(context).pop();
                              }
                            },
                            icon: const Icon(Icons.close_rounded,
                                color: AppColors.textMuted),
                          ),
                          Expanded(
                            child: HpDuelHeader(
                              self: duel.selfPlayer,
                              opponent: duel.opponentPlayer,
                              roundNumber: duel.roundNumber,
                              multiplier: duel.damageMultiplier,
                              remainingSec: duel.remainingSec,
                              durationSec: duel.durationSec,
                              selfLocked: duel.selfLocked,
                              opponentLocked: duel.opponentLocked,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      if (duel.currentPrompt != null)
                        PortraitCard(
                          prompt: duel.currentPrompt!,
                          serverUrl: widget.prefs.serverUrl,
                          revealedAnswer: result?.answer,
                          height: 148,
                        ),
                      if (voiceUrl != null)
                        VoiceButton(
                          url: AppConfig.resolvePortraitUrl(
                              widget.prefs.serverUrl, voiceUrl),
                          language: languageNamesTr[result?.language],
                        ),
                      if (who != null)
                        Text(
                          'Burada doğan kim? ${who.birthplace.city}, '
                          '${countryNamesTr[who.birthplace.countryCode] ?? who.birthplace.country} · ${who.birthYear}',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                              fontSize: 16, fontWeight: FontWeight.w900),
                        ),
                      const SizedBox(height: 8),
                      Expanded(
                        flex: 2,
                        child: Stack(
                          children: [
                            InteractiveWorldMap(
                              turkey: duel.currentPrompt?.turkeyView ?? false,
                              selectedPin: myPin,
                              opponentPin: oppPin,
                              answerPin: ansPin,
                              answerLabel:
                                  voiceUrl != null ? 'Doğru yer' : null,
                              selfLabel:
                                  widget.prefs.nickname.split(' ').first,
                              opponentLabel:
                                  duel.opponentPlayer?.nickname ?? 'Rakip',
                              mapStyle: widget.prefs.mapStyle,
                              onCycleMapStyle: () async {
                                await widget.prefs.cycleMapStyle();
                                setState(() {});
                              },
                              interactivePinning:
                                  duel.phase == DuelPhase.playing &&
                                      who == null &&
                                      !duel.selfLocked,
                              fitToResult: true,
                              onPinChanged: (p) =>
                                  setState(() => _selectedPin = p),
                            ),
                            // Bump-style quick tactile emoji bar
                            Positioned(
                              left: 10,
                              bottom: 10,
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 6, vertical: 4),
                                decoration: BoxDecoration(
                                  color: AppColors.bg.withValues(alpha: 0.85),
                                  borderRadius: BorderRadius.circular(99),
                                  border: Border.all(color: AppColors.border),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: _quickReactions
                                      .map(
                                        (e) => GestureDetector(
                                          onTap: () => _triggerSticker(e),
                                          child: Padding(
                                            padding: const EdgeInsets.symmetric(
                                                horizontal: 5, vertical: 2),
                                            child: Text(e,
                                                style: const TextStyle(
                                                    fontSize: 17)),
                                          ),
                                        ),
                                      )
                                      .toList(),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 8),
                      if (who != null) ...[
                        Expanded(flex: 3, child: _faces(who, result)),
                        const SizedBox(height: 8),
                      ],
                      if (duel.phase == DuelPhase.playing && who != null)
                        Text(
                          duel.selfLocked ? 'RAKİP BEKLENİYOR...' : 'BİR YÜZ SEÇ',
                          style: const TextStyle(fontWeight: FontWeight.w900),
                        )
                      else if (duel.phase == DuelPhase.playing)
                        BumpButton(
                          onPressed: (!duel.selfLocked && _selectedPin != null)
                              ? _lockGuess
                              : null,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                duel.selfLocked
                                    ? Icons.hourglass_top_rounded
                                    : Icons.lock_rounded,
                                size: 20,
                              ),
                              const SizedBox(width: 8),
                              Text(
                                duel.selfLocked
                                    ? 'RAKİP BEKLENİYOR...'
                                    : _selectedPin == null
                                        ? 'HARİTAYA PİN BIRAK'
                                        : 'TAHMİNİ KİLİTLE',
                              ),
                            ],
                          ),
                        )
                      else if (result != null)
                        _buildRoundOutcome(result, myRes, oppRes),
                    ],
                  ),
                ),
              ),
            ),
            if (duel.noticeMessage != null)
              Positioned(
                left: 24,
                right: 24,
                bottom: 96,
                child: IgnorePointer(
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Colors.black87,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Text(
                      duel.noticeMessage!,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ),
                ),
              ),
            // Floating emoji stickers
            ..._floatingStickers.map(
              (item) => Positioned(
                bottom: 110,
                left: 44,
                child: FloatingEmojiSticker(
                  key: ValueKey(item.$1),
                  emoji: item.$2,
                  onComplete: () {
                    if (!mounted) return;
                    setState(() =>
                        _floatingStickers.removeWhere((x) => x.$1 == item.$1));
                  },
                ),
              ),
            ),
            ConfettiBurstOverlay(triggerKey: _confettiKey),
          ],
        ),
      ),
    );
  }

  String _outcome(DuelPlayerRoundResult? r) {
    if (r == null || r.timedOut) return 'Süre doldu';
    if (widget.duel.currentWho != null) {
      return r.correct == true ? 'Doğru' : 'Yanlış';
    }
    return r.correct == true ? 'Doğru yer' : formatDistanceKm(r.distanceKm);
  }

  Widget _buildRoundOutcome(
    DuelRoundResult result,
    DuelPlayerRoundResult? myRes,
    DuelPlayerRoundResult? oppRes,
  ) {
    final iWonRound = (myRes?.score ?? 0) > (oppRes?.score ?? 0);
    final draw = (myRes?.score ?? 0) == (oppRes?.score ?? 0);

    final accent = draw
        ? AppColors.textSecondary
        : iWonRound
            ? AppColors.primary
            : AppColors.danger;

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: accent.withValues(alpha: 0.75), width: 1.6),
      ),
      child: Column(
        children: [
          Row(
            children: [
              Text(
                draw
                    ? 'Berabere!'
                    : iWonRound
                        ? '⚡ -${formatNumber(result.damageDealt)} HP hasar verdin!'
                        : '💥 -${formatNumber(result.damageDealt)} HP hasar aldın!',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w900,
                  color: accent,
                ),
              ),
              const Spacer(),
              Text(
                '${result.multiplier}×',
                style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: AppColors.gold),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: Text(
                  'Sen: ${_outcome(myRes)} (${formatNumber(myRes?.score ?? 0)})',
                  style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.primary,
                      fontWeight: FontWeight.w700),
                ),
              ),
              Expanded(
                child: Text(
                  'Rakip: ${_outcome(oppRes)} (${formatNumber(oppRes?.score ?? 0)})',
                  textAlign: TextAlign.right,
                  style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.opponent,
                      fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          if (result.language != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                '${countryListTr(result.countries)}\nSes: Google FLEURS, kısaltıldı · CC BY 4.0',
                textAlign: TextAlign.center,
                style: const TextStyle(
                    fontSize: 11.5, color: AppColors.textSecondary),
              ),
            ),
          if (!result.matchEnded) ...[
            const SizedBox(height: 8),
            BumpButton(
              padding: const EdgeInsets.symmetric(vertical: 11),
              depth: 4,
              onPressed: () => widget.duel.readyForNextRound(),
              child: const Text('SONRAKİ TURA HAZIRIM'),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildMatchOver(DuelSocketService duel) {
    final iWon = duel.winnerId == duel.myPlayerId;
    final draw = duel.winnerId == null;
    final eloDelta = duel.eloDeltaByPlayer[duel.myPlayerId] ?? 0;
    final newElo = duel.newEloByPlayer[duel.myPlayerId];

    final color = draw
        ? AppColors.gold
        : iWon
            ? AppColors.primary
            : AppColors.danger;

    return Scaffold(
      body: Stack(
        children: [
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(
                    draw
                        ? Icons.handshake_rounded
                        : iWon
                            ? Icons.emoji_events_rounded
                            : Icons.shield_outlined,
                    size: 78,
                    color: color,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    draw
                        ? 'BERABERE'
                        : iWon
                            ? 'ZAFER!'
                            : 'YENİLGİ',
                    style: TextStyle(
                      fontSize: 38,
                      fontWeight: FontWeight.w900,
                      color: color,
                    ),
                  ),
                  if (duel.noticeMessage != null) ...[
                    const SizedBox(height: 6),
                    Text(
                      duel.noticeMessage!,
                      style: const TextStyle(color: AppColors.textSecondary),
                    ),
                  ],
                  const SizedBox(height: 16),
                  if (newElo != null)
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 18, vertical: 10),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(99),
                        border: Border.all(color: AppColors.border, width: 1.5),
                      ),
                      child: Text(
                        'ELO: $newElo (${eloDelta >= 0 ? '+$eloDelta' : eloDelta})',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                          color: eloDelta >= 0
                              ? AppColors.primary
                              : AppColors.danger,
                        ),
                      ),
                    ),
                  const SizedBox(height: 24),
                  ...duel.players.map(
                    (p) => Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(
                          color: p.id == duel.winnerId
                              ? AppColors.gold
                              : AppColors.border,
                          width: 1.5,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            p.id == duel.winnerId
                                ? Icons.workspace_premium_rounded
                                : Icons.person_rounded,
                            color: p.id == duel.winnerId
                                ? AppColors.gold
                                : AppColors.textSecondary,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(p.nickname,
                                    style: const TextStyle(
                                        fontSize: 15,
                                        fontWeight: FontWeight.w800)),
                                Text(
                                  duel.currentWho != null
                                      ? '${p.roundsWon} tur kazandı'
                                      : '${p.roundsWon} tur kazandı • Toplam ${formatDistanceKm(p.totalDistanceKm)}',
                                  style: const TextStyle(
                                      fontSize: 12,
                                      color: AppColors.textSecondary),
                                ),
                              ],
                            ),
                          ),
                          Text(
                            '${formatNumber(p.hp)} HP',
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w900,
                              color: AppColors.primary,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  BumpButton(
                    onPressed: () {
                      duel.leaveMatch();
                      Navigator.of(context).pop();
                    },
                    child: const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.replay_rounded, size: 20),
                        SizedBox(width: 8),
                        Text('LOBİYE DÖN'),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          ConfettiBurstOverlay(triggerKey: _confettiKey),
        ],
      ),
    );
  }
}
