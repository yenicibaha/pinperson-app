import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:latlong2/latlong.dart';
import '../models/category.dart';
import '../models/celebrity.dart';
import '../models/game_models.dart';
import '../services/api_service.dart';
import '../services/local_prefs_service.dart';
import '../theme/app_theme.dart';
import '../widgets/bump_button.dart';
import '../widgets/celebration_overlay.dart';
import '../widgets/interactive_world_map.dart';
import '../widgets/portrait_card.dart';
import '../widgets/share_result_sheet.dart';

class SoloGameScreen extends StatefulWidget {
  final SoloSessionData session;
  final ApiService api;
  final LocalPrefsService prefs;

  const SoloGameScreen({
    super.key,
    required this.session,
    required this.api,
    required this.prefs,
  });

  @override
  State<SoloGameScreen> createState() => _SoloGameScreenState();
}

class _SoloGameScreenState extends State<SoloGameScreen> {
  int _roundIndex = 0;
  LatLng? _selectedPin;
  GuessResult? _currentResult;
  bool _submitting = false;
  bool _finished = false;
  int _totalScore = 0;
  int _confettiKey = 0;
  bool _newlyDiscoveredCountry = false;
  final List<GuessResult> _history = [];
  String? _createdChallengeCode;
  bool _creatingChallenge = false;

  PublicRoundPrompt get _prompt => widget.session.rounds[_roundIndex];
  int get _maxTotalScore =>
      (widget.session.rounds.length * 5000 * (widget.session.faceOnly ? 1.25 : 1.0))
          .round();

  String get _modeTitle {
    switch (widget.session.kind) {
      case SoloModeKind.daily:
        return 'Günlük #${widget.session.puzzleNumber ?? 1}';
      case SoloModeKind.challenge:
        return 'Meydan Okuma ${widget.session.challengeCode ?? ''}';
      case SoloModeKind.solo:
        return categoryTitle(widget.session.category);
    }
  }

  Future<void> _lockGuess() async {
    if (_selectedPin == null || _submitting || _currentResult != null) return;
    HapticFeedback.mediumImpact();
    setState(() => _submitting = true);

    try {
      late final GuessResult res;
      switch (widget.session.kind) {
        case SoloModeKind.solo:
          res = await widget.api.submitSoloGuess(
            sessionId: widget.session.sessionId!,
            roundIndex: _roundIndex,
            lat: _selectedPin!.latitude,
            lng: _selectedPin!.longitude,
          );
          break;
        case SoloModeKind.daily:
          res = await widget.api.submitDailyGuess(
            playToken: widget.session.playToken ?? '',
            roundIndex: _roundIndex,
            lat: _selectedPin!.latitude,
            lng: _selectedPin!.longitude,
          );
          break;
        case SoloModeKind.challenge:
          res = await widget.api.submitChallengeGuess(
            code: widget.session.challengeCode!,
            roundIndex: _roundIndex,
            lat: _selectedPin!.latitude,
            lng: _selectedPin!.longitude,
          );
          break;
      }

      var discovered = false;
      if (res.distanceKm <= 600 && !res.answer.isOrigin) {
        discovered = await widget.prefs
            .recordDiscoveredCountry(res.answer.birthplace.countryCode);
      }

      if (res.bullseye || res.baseScore >= 4400) {
        HapticFeedback.heavyImpact();
      }
      if (!mounted) return;
      setState(() {
        _currentResult = res;
        _totalScore += res.score;
        _history.add(res);
        _newlyDiscoveredCountry = discovered;
        if (res.bullseye || res.baseScore >= 4400) {
          _confettiKey += 1;
        }
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _nextRound() async {
    if (_roundIndex + 1 < widget.session.rounds.length) {
      setState(() {
        _roundIndex += 1;
        _selectedPin = null;
        _currentResult = null;
        _newlyDiscoveredCountry = false;
      });
      return;
    }

    setState(() {
      _finished = true;
      _confettiKey += 1;
    });

    if (widget.session.kind == SoloModeKind.daily &&
        widget.session.dateKey != null) {
      await widget.prefs.markDailyCompleted(widget.session.dateKey!);
      await _submitDaily();
    }
  }

  Future<void> _submitDaily() async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      final counted = await widget.api.submitDailyScore(
        prefs: widget.prefs,
        playToken: widget.session.playToken ?? '',
      );
      messenger.showSnackBar(SnackBar(
        content: Text(counted
            ? 'Skorun sıralamaya yazıldı.'
            : 'Bugün zaten oynadın. Sıralamada ilk skorun geçerli.'),
      ));
    } catch (_) {
      await widget.prefs.clearToken();
      messenger.showSnackBar(SnackBar(
        duration: const Duration(seconds: 12),
        content: const Text('Skor kaydedilemedi.'),
        action: SnackBarAction(label: 'Tekrar dene', onPressed: _submitDaily),
      ));
    }
  }

  Future<void> _generateChallengeLink() async {
    if (_creatingChallenge) return;
    setState(() => _creatingChallenge = true);
    try {
      final code = await widget.api.createChallenge(
        category: widget.session.category,
        faceOnly: widget.session.faceOnly,
        creatorNickname: widget.prefs.nickname,
        creatorScore: _totalScore,
        celebrityIds: _history.map((r) => r.answer.id).toList(),
      );
      setState(() => _createdChallengeCode = code);
      if (!mounted) return;
      final txt = buildEmojiShareText(
        title: _modeTitle,
        totalScore: _totalScore,
        maxScore: _maxTotalScore,
        results: _history,
        challengeCode: code,
      );
      await copyTextWithFeedback(
          context, txt, 'Meydan okuma kodu kopyalandı: $code');
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _creatingChallenge = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_finished) return _buildSummaryScreen();

    final answerPin = _currentResult?.answer.pin(_selectedPin);

    return Scaffold(
      appBar: AppBar(
        title: Text(_modeTitle),
        actions: [
          Center(
            child: Container(
              margin: const EdgeInsets.only(right: 12),
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(99),
                border: Border.all(color: AppColors.primary.withValues(alpha: 0.5)),
              ),
              child: TweenAnimationBuilder<int>(
                tween: IntTween(begin: 0, end: _totalScore),
                duration: const Duration(milliseconds: 500),
                builder: (_, val, _) => Text(
                  '${formatNumber(val)} p',
                  style: const TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w900,
                    color: AppColors.primary,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
      body: Stack(
        children: [
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 4, 12, 12),
              child: Column(
                children: [
                  Row(
                    children: [
                      Text(
                        'Tur ${_roundIndex + 1} / ${widget.session.rounds.length}',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w800,
                          color: AppColors.textSecondary,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(99),
                          child: LinearProgressIndicator(
                            value: (_roundIndex + (_currentResult != null ? 1 : 0)) /
                                widget.session.rounds.length,
                            minHeight: 6,
                            backgroundColor: AppColors.surfaceLight,
                            valueColor: const AlwaysStoppedAnimation<Color>(
                                AppColors.primary),
                          ),
                        ),
                      ),
                      if (widget.session.creatorScore != null) ...[
                        const SizedBox(width: 10),
                        Text(
                          'Hedef: ${formatNumber(widget.session.creatorScore!)}',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                            color: AppColors.gold,
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 10),
                  PortraitCard(
                    prompt: _prompt,
                    serverUrl: widget.prefs.serverUrl,
                    revealedAnswer: _currentResult?.answer,
                    height: 162,
                  ),
                  const SizedBox(height: 10),
                  Expanded(
                    child: InteractiveWorldMap(
                      turkey: _prompt.turkeyView,
                      selectedPin: _selectedPin,
                      answerPin: answerPin,
                      selfLabel: widget.prefs.nickname.split(' ').first,
                      mapStyle: widget.prefs.mapStyle,
                      onCycleMapStyle: () async {
                        await widget.prefs.cycleMapStyle();
                        setState(() {});
                      },
                      interactivePinning: _currentResult == null,
                      fitToResult: true,
                      onPinChanged: (p) => setState(() => _selectedPin = p),
                    ),
                  ),
                  const SizedBox(height: 10),
                  if (_currentResult == null)
                    BumpButton(
                      onPressed:
                          (_selectedPin != null && !_submitting) ? _lockGuess : null,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (_submitting)
                            const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Color(0xFF041A0E),
                              ),
                            )
                          else
                            const Icon(Icons.lock_rounded, size: 20),
                          const SizedBox(width: 8),
                          Text(
                            _selectedPin == null
                                ? 'ÖNCE HARİTAYA PİN BIRAK'
                                : 'TAHMİNİ KİLİTLE',
                          ),
                        ],
                      ),
                    )
                  else
                    _buildRoundResultPanel(_currentResult!),
                ],
              ),
            ),
          ),
          ConfettiBurstOverlay(triggerKey: _confettiKey),
        ],
      ),
    );
  }

  Widget _buildRoundResultPanel(GuessResult r) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: r.bullseye
              ? AppColors.gold
              : AppColors.primary.withValues(alpha: 0.7),
          width: 1.6,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                r.bullseye
                    ? '🎯 BULLSEYE!'
                    : '${r.distanceEmoji} ${formatDistanceKm(r.distanceKm)}',
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w900,
                  color: r.bullseye ? AppColors.gold : AppColors.textPrimary,
                ),
              ),
              const Spacer(),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(99),
                ),
                child: TweenAnimationBuilder<int>(
                  tween: IntTween(begin: 0, end: r.score),
                  duration: const Duration(milliseconds: 520),
                  builder: (_, val, _) => Text(
                    '+${formatNumber(val)} p',
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w900,
                      color: AppColors.primary,
                    ),
                  ),
                ),
              ),
            ],
          ),
          if (_newlyDiscoveredCountry)
            Padding(
              padding: const EdgeInsets.only(top: 5),
              child: Text(
                '🌍 Yeni ülke keşfedildi: ${r.answer.birthplace.country}!',
                style: const TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w800,
                    color: AppColors.info),
              ),
            ),
          if (r.bonusMultiplier > 1.0)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                'Temel ${formatNumber(r.baseScore)} × ${r.bonusMultiplier} Yüz Modu Bonusu',
                style: const TextStyle(fontSize: 11, color: AppColors.gold),
              ),
            ),
          if (r.answer.funFactTr.isNotEmpty) ...[
            const SizedBox(height: 7),
            Text(
              r.answer.funFactTr,
              style: const TextStyle(
                fontSize: 12.5,
                color: AppColors.textSecondary,
                height: 1.35,
              ),
            ),
          ],
          const SizedBox(height: 12),
          BumpButton(
            onPressed: _nextRound,
            color: r.bullseye ? AppColors.gold : AppColors.primary,
            shadowColor: r.bullseye ? AppColors.goldDark : AppColors.primaryDark,
            textColor: r.bullseye ? Colors.white : const Color(0xFF041A0E),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  _roundIndex + 1 < widget.session.rounds.length
                      ? 'SONRAKİ TUR'
                      : 'SONUÇLARI GÖR',
                ),
                const SizedBox(width: 6),
                Icon(
                  _roundIndex + 1 < widget.session.rounds.length
                      ? Icons.arrow_forward_rounded
                      : Icons.emoji_events_rounded,
                  size: 20,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSummaryScreen() {
    final avgDist = _history.isEmpty
        ? 0.0
        : _history.map((e) => e.distanceKm).reduce((a, b) => a + b) /
            _history.length;
    final beatCreator = widget.session.creatorScore != null &&
        _totalScore > widget.session.creatorScore!;

    return Scaffold(
      appBar: AppBar(title: const Text('Maç Özeti')),
      body: Stack(
        children: [
          SafeArea(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Container(
                  padding: const EdgeInsets.all(22),
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      colors: [
                        AppColors.primary.withValues(alpha: 0.24),
                        AppColors.surface,
                      ],
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                    borderRadius: BorderRadius.circular(24),
                    border: Border.all(
                        color: AppColors.primary.withValues(alpha: 0.55),
                        width: 1.6),
                  ),
                  child: Column(
                    children: [
                      Text(_modeTitle,
                          style: const TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                              color: AppColors.textSecondary)),
                      const SizedBox(height: 6),
                      TweenAnimationBuilder<int>(
                        tween: IntTween(begin: 0, end: _totalScore),
                        duration: const Duration(milliseconds: 700),
                        builder: (_, val, _) => Text(
                          formatNumber(val),
                          style: const TextStyle(
                            fontSize: 48,
                            fontWeight: FontWeight.w900,
                            color: AppColors.primary,
                            height: 1.0,
                          ),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '/ ${formatNumber(_maxTotalScore)} puan • Ort. ${formatDistanceKm(avgDist)}',
                        style: const TextStyle(
                            fontSize: 13, color: AppColors.textSecondary),
                      ),
                      if (widget.session.creatorScore != null) ...[
                        const SizedBox(height: 10),
                        Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 6),
                          decoration: BoxDecoration(
                            color: (beatCreator
                                    ? AppColors.primary
                                    : AppColors.danger)
                                .withValues(alpha: 0.18),
                            borderRadius: BorderRadius.circular(99),
                          ),
                          child: Text(
                            beatCreator
                                ? '🏆 ${widget.session.creatorNickname ?? 'Rakibini'} (${formatNumber(widget.session.creatorScore!)}) geçtin!'
                                : 'Hedef ${formatNumber(widget.session.creatorScore!)} puan — tekrar dene!',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: beatCreator
                                  ? AppColors.primary
                                  : AppColors.danger,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: BumpButton(
                        onPressed: () {
                          final txt = buildEmojiShareText(
                            title: _modeTitle,
                            totalScore: _totalScore,
                            maxScore: _maxTotalScore,
                            results: _history,
                            challengeCode: _createdChallengeCode,
                          );
                          copyTextWithFeedback(
                              context, txt, 'Skor kartı kopyalandı!');
                        },
                        child: const Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(Icons.share_rounded, size: 18),
                            SizedBox(width: 6),
                            Text('Kopyala'),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: BumpButton(
                        color: AppColors.gold,
                        shadowColor: AppColors.goldDark,
                        textColor: Colors.white,
                        onPressed:
                            _creatingChallenge ? null : _generateChallengeLink,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(Icons.bolt_rounded, size: 18),
                            const SizedBox(width: 4),
                            Flexible(
                              child: Text(
                                _createdChallengeCode ?? 'Meydan Oku',
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 18),
                const Text(
                  'Tur Detayları',
                  style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 10),
                ..._history.map(
                  (r) => Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Row(
                      children: [
                        Text(r.distanceEmoji,
                            style: const TextStyle(fontSize: 20)),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                r.answer.name,
                                style: const TextStyle(
                                    fontSize: 14, fontWeight: FontWeight.w800),
                              ),
                              Text(
                                r.answer.placeLabel,
                                style: const TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textSecondary),
                              ),
                            ],
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              '+${formatNumber(r.score)}',
                              style: const TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w900,
                                color: AppColors.primary,
                              ),
                            ),
                            Text(
                              formatDistanceKm(r.distanceKm),
                              style: const TextStyle(
                                  fontSize: 11, color: AppColors.textMuted),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                TextButton.icon(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.home_rounded),
                  label: const Text('Ana Sayfaya Dön'),
                ),
              ],
            ),
          ),
          ConfettiBurstOverlay(triggerKey: _confettiKey),
        ],
      ),
    );
  }
}
