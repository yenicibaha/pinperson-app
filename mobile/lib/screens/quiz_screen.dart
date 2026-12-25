import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:latlong2/latlong.dart';
import '../config/app_config.dart';
import '../models/celebrity.dart';
import '../models/country_names.dart';
import '../models/game_models.dart';
import '../services/api_service.dart';
import '../services/local_prefs_service.dart';
import '../theme/app_theme.dart';
import '../widgets/bump_button.dart';
import '../widgets/face_tile.dart';
import '../widgets/interactive_world_map.dart';
import '../widgets/portrait_card.dart';
import '../widgets/voice_button.dart';


/// Hayatta Kal, Ters Oyna and Hangi Dil?. The server keeps the score.
class QuizScreen extends StatefulWidget {
  final String mode;
  final ApiService api;
  final LocalPrefsService prefs;

  const QuizScreen({
    super.key,
    required this.mode,
    required this.api,
    required this.prefs,
  });

  @override
  State<QuizScreen> createState() => _QuizScreenState();
}

class _QuizScreenState extends State<QuizScreen> {
  QuizStart? _game;
  QuizRound? _round;
  QuizResult? _result;
  int? _picked;
  LatLng? _pin;
  int _score = 0;
  int _lives = 3;
  int _left = 0;
  bool _busy = false;
  bool _done = false;
  bool _record = false;
  String? _error;
  Timer? _timer;
  DateTime _deadline = DateTime.now();

  bool get _voice => widget.mode.startsWith('lang');
  bool get _hasLives => widget.mode.endsWith('survival');
  bool get _onMap => widget.mode != 'who';
  String get _title => switch (widget.mode) {
        'survival' => 'Hayatta Kal',
        'who' => 'Ters Oyna',
        'lang' => 'Hangi Dil?',
        _ => 'Hangi Dil? · 3 can',
      };

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _start() async {
    setState(() {
      _error = null;
      _done = false;
      _round = null;
      _result = null;
    });
    try {
      // Without an identity the game still works, only the record is not saved.
      await widget.api.ensureIdentity(widget.prefs).catchError((_) {});
      final game = await widget.api.startQuiz(widget.mode, widget.prefs);
      if (!mounted) return;
      _game = game;
      _score = 0;
      _lives = 3;
      _record = false;
      _open(game.round);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  void _open(QuizRound round) {
    _timer?.cancel();
    _deadline = DateTime.now().add(Duration(seconds: round.durationSec));
    setState(() {
      _round = round;
      _result = null;
      _picked = null;
      _pin = null;
      _error = null;
      _left = round.durationSec;
    });
    _timer = Timer.periodic(const Duration(milliseconds: 250), (t) {
      final ms = _deadline.difference(DateTime.now()).inMilliseconds;
      final left = ms <= 0 ? 0 : (ms / 1000).ceil();
      if (left != _left) setState(() => _left = left);
      if (left == 0) {
        t.cancel();
        _answer(pin: _pin); // a pin that was not confirmed still counts
      }
    });
  }

  Future<void> _answer({int? choice, LatLng? pin}) async {
    if (_busy || _result != null || _round == null) return;
    _timer?.cancel();
    setState(() {
      _busy = true;
      _picked = choice;
      _error = null;
    });
    try {
      final r = await widget.api
          .answerQuiz(_game!.sessionId, _round!.roundIndex, {
        if (_onMap)
          'guess': pin == null
              ? null
              : {'lat': pin.latitude, 'lng': pin.longitude}
        else
          'choice': choice,
      });
      if (r.over) _record = await widget.prefs.saveBest(widget.mode, r.score);
      if (!mounted) return;
      r.correct ? HapticFeedback.lightImpact() : HapticFeedback.heavyImpact();
      setState(() {
        _result = r;
        _score = r.score;
        _lives = r.lives ?? _lives;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _next() async {
    if (_busy) return;
    if (_result!.over) {
      setState(() => _done = true);
      return;
    }
    setState(() => _busy = true);
    try {
      final round = await widget.api.nextQuizRound(_game!.sessionId);
      if (mounted) _open(round);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Color _edge(int i) {
    final r = _result;
    if (r == null) return _picked == i ? Colors.white : AppColors.border;
    if (i == r.correctChoice) return AppColors.primary;
    if (_picked == i) return AppColors.danger;
    return AppColors.border;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(_title)),
      body: SafeArea(
        child: _done
            ? _summary()
            : _round == null
                ? Center(
                    child: _error == null
                        ? const CircularProgressIndicator()
                        : _errorBox(_start),
                  )
                : _play(_round!),
      ),
    );
  }

  Widget _errorBox(VoidCallback retry) => Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(_error!, textAlign: TextAlign.center),
            TextButton(onPressed: retry, child: const Text('Tekrar dene')),
          ],
        ),
      );

  Widget _summary() => Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            children: [
              Text(formatNumber(_score),
                  style: const TextStyle(
                      fontSize: 72, fontWeight: FontWeight.w900)),
              Text(
                _hasLives
                    ? (_voice ? 'kayıt bildin' : 'kişi bildin')
                    : '${_game!.totalRounds} turda ${_result!.correctCount} doğru',
                style: const TextStyle(color: AppColors.textSecondary),
              ),
              const SizedBox(height: 10),
              Text(
                _record
                    ? '🏆 Yeni rekor!'
                    : 'Rekor: ${formatNumber(widget.prefs.bestOf(widget.mode))}',
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 26),
              BumpButton(
                  onPressed: _start, child: const Text('Tekrar oyna')),
              TextButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: const Text('Ana sayfa')),
            ],
          ),
        ),
      );

  Widget _header(QuizRound round) {
    final r = _result;
    final total = _game!.totalRounds;
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(total == null
            ? '${round.roundIndex + 1}. tur'
            : '${round.roundIndex + 1}/$total'),
        if (_hasLives)
          Semantics(
            label: '$_lives can kaldı',
            excludeSemantics: true,
            child: Text('❤️' * _lives + '🖤' * (3 - _lives)),
          ),
        Text(r == null ? '$_left sn' : '—',
            style: TextStyle(
                fontWeight: FontWeight.w900,
                color: _left <= 5 && r == null ? AppColors.danger : null)),
        Text(formatNumber(_score),
            style: const TextStyle(fontWeight: FontWeight.w900)),
      ],
    );
  }

  Widget _verdict(QuizResult r) => Text(
        r.correct
            ? 'Doğru!'
            : r.timedOut
                ? 'Süre doldu'
                : _hasLives
                    ? 'Can gitti'
                    : 'Yanlış',
        style: TextStyle(
            fontSize: 21,
            fontWeight: FontWeight.w900,
            color: r.correct ? AppColors.primary : AppColors.danger),
      );

  Widget _nextButton(QuizResult r) => BumpButton(
        onPressed: _busy ? null : _next,
        child: Text(r.over ? 'Sonucu gör' : 'Sıradaki'),
      );

  Widget _photoCredit(RevealedAnswer a) => Text(
        'Fotoğraf: ${a.attribution.author} · ${a.attribution.license}',
        style: const TextStyle(fontSize: 11, color: AppColors.textSecondary),
      );

  Widget _play(QuizRound round) {
    if (_onMap) return _mapPlay(round);
    final r = _result;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _header(round),
        const SizedBox(height: 12),
        ..._whoBody(round),
        if (_error != null) _errorBox(() => _answer(choice: _picked)),
        if (r != null) ...[
          const SizedBox(height: 14),
          _verdict(r),
          Text('${r.answer!.name} · ${r.answer!.placeLabel}'),
          _photoCredit(r.answer!),
          const SizedBox(height: 12),
          _nextButton(r),
        ],
      ],
    );
  }

  Widget _mapPlay(QuizRound round) {
    final r = _result;
    final answerPin = r == null
        ? null
        : _voice
            ? (r.correct ? null : r.spot)
            : r.answer!.pin(_pin);
    return Padding(
      padding: const EdgeInsets.all(12),
      child: Column(
        children: [
          _header(round),
          const SizedBox(height: 8),
          if (_voice)
            VoiceButton(
              url: AppConfig.resolvePortraitUrl(
                  widget.prefs.serverUrl, round.voiceUrl),
              language: languageNamesTr[r?.language],
            )
          else
            PortraitCard(
              prompt: round.prompt!,
              serverUrl: widget.prefs.serverUrl,
              revealedAnswer: r?.answer,
              height: 140,
            ),
          const SizedBox(height: 8),
          Expanded(
            child: InteractiveWorldMap(
              turkey: round.prompt?.turkeyView ?? false,
              selectedPin: _pin,
              answerPin: answerPin,
              answerLabel: _voice ? 'Doğru yer' : null,
              mapStyle: widget.prefs.mapStyle,
              onCycleMapStyle: () async {
                await widget.prefs.cycleMapStyle();
                if (mounted) setState(() {});
              },
              interactivePinning: r == null && !_busy,
              fitToResult: true,
              onPinChanged: (p) => setState(() => _pin = p),
            ),
          ),
          const SizedBox(height: 8),
          if (_error != null)
            _errorBox(() => _answer(pin: _pin))
          else if (r == null) ...[
            Text(
              _voice
                  ? 'Dilin konuşulduğu bir yere pin bırak'
                  : 'Doğduğu yere pin at · en çok ${round.hitKm} km',
              style: const TextStyle(
                  fontSize: 12.5, color: AppColors.textSecondary),
            ),
            const SizedBox(height: 6),
            BumpButton(
              onPressed:
                  _pin == null || _busy ? null : () => _answer(pin: _pin),
              child: const Text('TAHMİN ET'),
            ),
          ] else ...[
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                _verdict(r),
                Text(
                  [
                    if (r.distanceKm != null && !(_voice && r.correct))
                      formatDistanceKm(r.distanceKm!),
                    if (r.gained > 0) '+${formatNumber(r.gained)}',
                  ].join(' · '),
                  style: const TextStyle(fontWeight: FontWeight.w900),
                ),
              ],
            ),
            if (_voice) ...[
              Text(countryListTr(r.countries), textAlign: TextAlign.center),
              const Text('Ses: Google FLEURS, kısaltıldı · CC BY 4.0',
                  style:
                      TextStyle(fontSize: 11, color: AppColors.textSecondary)),
            ] else ...[
              Text('${r.answer!.name} · ${r.answer!.placeLabel}'),
              _photoCredit(r.answer!),
            ],
            const SizedBox(height: 8),
            _nextButton(r),
          ],
        ],
      ),
    );
  }

  List<Widget> _whoBody(QuizRound round) {
    final b = round.birthplace!;
    return [
      SizedBox(
        height: 210,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(20),
          child: InteractiveWorldMap(
            key: ValueKey(round.roundIndex),
            answerPin: LatLng(b.lat, b.lng),
            mapStyle: widget.prefs.mapStyle,
            interactivePinning: false,
            fitToResult: true,
          ),
        ),
      ),
      const SizedBox(height: 12),
      Text('${b.city}, ${countryNamesTr[b.countryCode] ?? b.country}',
          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
      Text('Burada doğan kim? ${round.birthYear} doğumlu',
          style: const TextStyle(color: AppColors.textSecondary)),
      const SizedBox(height: 12),
      GridView.count(
        crossAxisCount: 2,
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        mainAxisSpacing: 10,
        crossAxisSpacing: 10,
        childAspectRatio: 0.95,
        children: [
          for (final (i, face) in round.faces.indexed)
            FaceTile(
              serverUrl: widget.prefs.serverUrl,
              path: face,
              index: i,
              name: _result?.names.elementAtOrNull(i),
              edge: _edge(i),
              onTap: () => _answer(choice: i),
            ),
        ],
      ),
    ];
  }
}
