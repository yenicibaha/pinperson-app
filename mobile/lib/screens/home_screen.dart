import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../models/game_models.dart';
import '../services/api_service.dart';
import '../services/duel_socket_service.dart';
import '../services/local_prefs_service.dart';
import '../widgets/category_picker.dart';
import '../theme/app_theme.dart';
import '../widgets/bump_button.dart';
import '../widgets/festive.dart';
import 'duel_lobby_screen.dart';
import 'leaderboard_screen.dart';
import 'quiz_screen.dart';
import 'settings_credits_screen.dart';
import 'solo_game_screen.dart';

class HomeScreen extends StatefulWidget {
  final LocalPrefsService prefs;
  final ApiService api;
  final DuelSocketService duel;

  const HomeScreen({
    super.key,
    required this.prefs,
    required this.api,
    required this.duel,
  });

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen>
    with SingleTickerProviderStateMixin {
  ServerHealth? _health;
  bool _checking = false;
  bool _loadingGame = false;
  String _selectedCategory = 'all';
  bool _faceOnly = false;
  late final AnimationController _ambientCtrl;

  static const _ambientSpots = [
    (Offset(0.24, 0.14), '⚽', AppColors.primary),
    (Offset(0.76, 0.18), '🎬', AppColors.gold),
    (Offset(0.46, 0.25), '⚽', AppColors.opponent),
    (Offset(0.68, 0.34), '⚽', AppColors.danger),
    (Offset(0.16, 0.32), '🎬', AppColors.info),
    (Offset(0.32, 0.44), '⚽', AppColors.primary),
  ];

  @override
  void initState() {
    super.initState();
    _ambientCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2200),
    )..repeat(reverse: true);
    widget.prefs.addListener(_refreshPrefs);
    _checkHealth();
  }

  @override
  void dispose() {
    _ambientCtrl.dispose();
    widget.prefs.removeListener(_refreshPrefs);
    super.dispose();
  }

  void _refreshPrefs() {
    if (mounted) setState(() {});
  }

  Future<void> _checkHealth() async {
    setState(() => _checking = true);
    try {
      final h = await widget.api.checkHealth();
      if (mounted) setState(() => _health = h);
    } catch (_) {
      if (mounted) setState(() => _health = null);
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  Future<void> _startDaily() async {
    setState(() => _loadingGame = true);
    try {
      final session = await widget.api.fetchDaily(faceOnly: _faceOnly);
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => SoloGameScreen(
            session: session,
            api: widget.api,
            prefs: widget.prefs,
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _loadingGame = false);
    }
  }

  Future<void> _startSolo() async {
    setState(() => _loadingGame = true);
    try {
      await widget.api.ensureIdentity(widget.prefs);
      final session = await widget.api.startSolo(
        category: _selectedCategory,
        faceOnly: _faceOnly,
        prefs: widget.prefs,
        count: 5,
      );
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => SoloGameScreen(
            session: session,
            api: widget.api,
            prefs: widget.prefs,
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _loadingGame = false);
    }
  }

  Future<void> _openChallengeDialog() async {
    final ctrl = TextEditingController();
    final code = await showDialog<String>(
      context: context,
      builder: (_) => AlertDialog(
        backgroundColor: AppColors.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
        title: const Text('Meydan Okuma Kodu'),
        content: TextField(
          controller: ctrl,
          maxLength: 6,
          textCapitalization: TextCapitalization.characters,
          decoration: const InputDecoration(
            hintText: 'Örn. A7K2P9',
            counterText: '',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('İptal'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(context).pop(ctrl.text.trim()),
            child: const Text('Başla'),
          ),
        ],
      ),
    );
    if (code == null || code.length < 4) return;
    setState(() => _loadingGame = true);
    try {
      final session = await widget.api.joinChallenge(code);
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => SoloGameScreen(
            session: session,
            api: widget.api,
            prefs: widget.prefs,
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      _showError(e.toString());
    } finally {
      if (mounted) setState(() => _loadingGame = false);
    }
  }

  void _showError(String msg) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(msg),
        action: SnackBarAction(
          label: 'Ayarlar',
          textColor: AppColors.primary,
          onPressed: () {
            Navigator.of(context)
                .push(
                  MaterialPageRoute(
                    builder: (_) => SettingsCreditsScreen(
                      prefs: widget.prefs,
                      api: widget.api,
                    ),
                  ),
                )
                .then((_) => _checkHealth());
          },
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final online = _health?.ok == true;
    final discoveredCount = widget.prefs.discoveredCountries.length;

    return Scaffold(
      body: Stack(
        children: [
          // Cartographic ambient backdrop (zero API cost & instant startup)
          Positioned.fill(
            child: IgnorePointer(
              child: LayoutBuilder(
                builder: (context, constraints) {
                  return Stack(
                    children: [
                      const Positioned.fill(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: RadialGradient(
                              center: Alignment(0.3, -0.55),
                              radius: 1.05,
                              colors: [
                                Color(0xFF23132B),
                                Color(0xFF10172B),
                                AppColors.bg,
                              ],
                            ),
                          ),
                        ),
                      ),
                      Positioned.fill(
                        child: CustomPaint(painter: _GeoGridPainter()),
                      ),
                      for (final spot in _ambientSpots)
                        Positioned(
                          left: constraints.maxWidth * spot.$1.dx - 17,
                          top: constraints.maxHeight * spot.$1.dy - 17,
                          child: AnimatedBuilder(
                            animation: _ambientCtrl,
                            builder: (_, _) {
                              final s = 0.88 + _ambientCtrl.value * 0.18;
                              return Transform.scale(
                                scale: s,
                                child: Container(
                                  width: 34,
                                  height: 34,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: spot.$3.withValues(alpha: 0.9),
                                    border: Border.all(
                                        color: Colors.white, width: 2),
                                    boxShadow: [
                                      BoxShadow(
                                        color: spot.$3.withValues(alpha: 0.55),
                                        blurRadius: 14,
                                      ),
                                    ],
                                  ),
                                  child: Center(
                                    child: Text(spot.$2,
                                        style: const TextStyle(fontSize: 14)),
                                  ),
                                ),
                              );
                            },
                          ),
                        ),
                    ],
                  );
                },
              ),
            ),
          ),
          // Smooth dark gradient scrim so cards pop cleanly
          Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [
                    AppColors.bg.withValues(alpha: 0.72),
                    AppColors.bg.withValues(alpha: 0.55),
                    AppColors.bg.withValues(alpha: 0.94),
                    AppColors.bg,
                  ],
                  stops: const [0.0, 0.25, 0.55, 1.0],
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                ),
              ),
            ),
          ),
          // Foreground Bump-style floating HUD & thumb-first action deck
          SafeArea(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 22),
              children: [
                // Floating Top Pill Bar
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: AppColors.surface.withValues(alpha: 0.9),
                    borderRadius: BorderRadius.circular(99),
                    border: Border.all(color: AppColors.border, width: 1.5),
                  ),
                  child: Row(
                    children: [
                      Container(
                        width: 36,
                        height: 36,
                        decoration: BoxDecoration(
                          gradient: const LinearGradient(
                            colors: [AppColors.primary, AppColors.info],
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                          ),
                          shape: BoxShape.circle,
                          border: Border.all(color: Colors.white, width: 2),
                        ),
                        child: const Icon(Icons.public_rounded,
                            color: Color(0xFF041A0E), size: 20),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text(
                              'Pin Person',
                              style: TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w900,
                                letterSpacing: -0.4,
                              ),
                            ),
                            Row(
                              children: [
                                Container(
                                  width: 7,
                                  height: 7,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: online
                                        ? AppColors.primary
                                        : AppColors.danger,
                                  ),
                                ),
                                const SizedBox(width: 5),
                                Text(
                                  _checking
                                      ? 'Bağlanıyor...'
                                      : online
                                          ? '${_health!.celebritiesCount} ünlü canlı'
                                          : 'Çevrimdışı',
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: AppColors.textSecondary,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                      _RoundIconBtn(
                        icon: Icons.leaderboard_rounded,
                        color: AppColors.gold,
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => LeaderboardScreen(api: widget.api),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      _RoundIconBtn(
                        icon: Icons.settings_rounded,
                        color: AppColors.textPrimary,
                        onTap: () => Navigator.of(context)
                            .push(
                              MaterialPageRoute(
                                builder: (_) => SettingsCreditsScreen(
                                  prefs: widget.prefs,
                                  api: widget.api,
                                ),
                              ),
                            )
                            .then((_) => _checkHealth()),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),

                // Bump Status Pills (Profile + Streak + Discovered Countries)
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    _StatusPill(
                      icon: Icons.person_rounded,
                      color: AppColors.primary,
                      text: widget.prefs.nickname,
                    ),
                    _StatusPill(
                      icon: Icons.local_fire_department_rounded,
                      color: AppColors.gold,
                      text: '${widget.prefs.dailyStreak} gün seri',
                    ),
                    _StatusPill(
                      icon: Icons.flag_rounded,
                      color: AppColors.info,
                      text: '$discoveredCount ülke keşfedildi',
                    ),
                    if (newYearSeason())
                      BumpTapScale(
                        onTap: () =>
                            widget.prefs.setFestive(!widget.prefs.festive),
                        child: _StatusPill(
                          icon: Icons.ac_unit_rounded,
                          color: widget.prefs.festive
                              ? AppColors.primary
                              : AppColors.textMuted,
                          text: widget.prefs.festive
                              ? '🎄 ${newYearLabel()}'
                              : 'Yılbaşı teması kapalı',
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 18),

                _groupTitle('Çok oyunculu'),
                // Primary Hero: 1v1 Live Arena (Bump 3D tactile card)
                BumpTapScale(
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => DuelLobbyScreen(
                        duel: widget.duel,
                        prefs: widget.prefs,
                      ),
                    ),
                  ),
                  child: Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      gradient: const LinearGradient(
                        colors: [Color(0xFF00B862), Color(0xFF6333D6)],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                      borderRadius: BorderRadius.circular(24),
                      border: Border.all(
                        color: Colors.white.withValues(alpha: 0.28),
                        width: 1.6,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: AppColors.primary.withValues(alpha: 0.25),
                          blurRadius: 22,
                          offset: const Offset(0, 8),
                        ),
                      ],
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 10, vertical: 5),
                              decoration: BoxDecoration(
                                color: Colors.black.withValues(alpha: 0.35),
                                borderRadius: BorderRadius.circular(99),
                              ),
                              child: const Text(
                                '⚡ CANLI 1v1 ARENA',
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w900,
                                  color: AppColors.gold,
                                ),
                              ),
                            ),
                            const Spacer(),
                            Container(
                              padding: const EdgeInsets.all(8),
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.2),
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(Icons.arrow_forward_rounded,
                                  color: Colors.white, size: 18),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        const Text(
                          '1v1 Doğum Yeri Düellosu',
                          style: TextStyle(
                            fontSize: 23,
                            fontWeight: FontWeight.w900,
                            color: Colors.white,
                            letterSpacing: -0.4,
                          ),
                        ),
                        const SizedBox(height: 5),
                        const Text(
                          'Rakibinden daha yakın pin at, 6.000 HP canını sıfırla! Hızlı eşleşme veya arkadaşınla özel oda.',
                          style: TextStyle(
                            fontSize: 13,
                            color: Color(0xFFE2E8F0),
                            height: 1.35,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 14),

                // Challenge code button
                BumpTapScale(
                  onTap: _loadingGame ? null : _openChallengeDialog,
                  child: Container(
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    decoration: BoxDecoration(
                      color: AppColors.surface.withValues(alpha: 0.9),
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: AppColors.border, width: 1.5),
                    ),
                    child: const Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.key_rounded, color: AppColors.info, size: 19),
                        SizedBox(width: 8),
                        Text(
                          'Meydan Okuma Kodu Gir',
                          style: TextStyle(
                              fontSize: 14, fontWeight: FontWeight.w800),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 22),

                _groupTitle('Tek oyunculu'),
                // Daily 5 tactile card
                BumpTapScale(
                  onTap: _loadingGame ? null : _startDaily,
                  child: Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: AppColors.surface.withValues(alpha: 0.95),
                      borderRadius: BorderRadius.circular(22),
                      border: Border.all(
                        color: AppColors.gold.withValues(alpha: 0.65),
                        width: 1.6,
                      ),
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 48,
                          height: 48,
                          decoration: BoxDecoration(
                            color: AppColors.gold,
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: const Icon(Icons.today_rounded,
                              color: Colors.white, size: 26),
                        ),
                        const SizedBox(width: 14),
                        const Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Günlük 5 Meydan Okuma',
                                style: TextStyle(
                                    fontSize: 16, fontWeight: FontWeight.w900),
                              ),
                              SizedBox(height: 2),
                              Text(
                                'Tüm dünyada aynı 5 ünlü • Emoji kartı paylaş',
                                style: TextStyle(
                                    fontSize: 12,
                                    color: AppColors.textSecondary),
                              ),
                            ],
                          ),
                        ),
                        const Icon(Icons.play_circle_fill_rounded,
                            color: AppColors.gold, size: 32),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 14),

                Row(
                  children: [
                    Expanded(
                      child: _modeCard('survival', '❤️ Hayatta Kal',
                          'Haritada bul, 3 canın var'),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: _modeCard('who', '🧩 Ters Oyna',
                          'Burada doğan yüzü seç'),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: _modeCard('lang', '🎧 Hangi Dil?',
                          'Dinle, haritada bul · 10 tur'),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: _modeCard('lang_survival', '🎧 Hangi Dil? ❤️',
                          'Aynı oyun, 3 canla'),
                    ),
                  ],
                ),
                const SizedBox(height: 16),

                // Solo Deck Card
                Container(
                  padding: const EdgeInsets.all(16),
                  decoration: BoxDecoration(
                    color: AppColors.surface.withValues(alpha: 0.95),
                    borderRadius: BorderRadius.circular(22),
                    border: Border.all(color: AppColors.border, width: 1.5),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Tek Kişilik Mod',
                        style:
                            TextStyle(fontSize: 16, fontWeight: FontWeight.w900),
                      ),
                      const SizedBox(height: 10),
                      CategoryPicker(
              value: _selectedCategory,
              onChanged: (c) => setState(() => _selectedCategory = c),
            ),
                      const SizedBox(height: 8),
                      Material(
                        color: Colors.transparent,
                        child: SwitchListTile(
                          contentPadding: EdgeInsets.zero,
                          value: _faceOnly,
                          activeThumbColor: AppColors.gold,
                          onChanged: (v) {
                            HapticFeedback.selectionClick();
                            setState(() => _faceOnly = v);
                          },
                          title: const Text(
                            'Yüz Modu (İsim Gizli • 1.25×)',
                            style: TextStyle(
                                fontSize: 13.5, fontWeight: FontWeight.w800),
                          ),
                          subtitle: const Text(
                            'Sadece fotoğrafa bakarak tahmin et',
                            style: TextStyle(
                                fontSize: 11.5, color: AppColors.textSecondary),
                          ),
                        ),
                      ),
                      const SizedBox(height: 8),
                      BumpButton(
                        onPressed: _loadingGame ? null : _startSolo,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (_loadingGame)
                              const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Color(0xFF041A0E),
                                ),
                              )
                            else
                              const Icon(Icons.explore_rounded, size: 20),
                            const SizedBox(width: 8),
                            const Text('HEMEN OYNA (5 TUR)'),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (widget.prefs.festive) const Positioned.fill(child: SnowOverlay()),
        ],
      ),
    );
  }

  Widget _groupTitle(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Text(text,
            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
      );

  Widget _modeCard(String mode, String title, String subtitle) {
    final best = widget.prefs.bestOf(mode);
    return BumpTapScale(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => QuizScreen(
            mode: mode,
            api: widget.api,
            prefs: widget.prefs,
          ),
        ),
      ),
      child: Container(
        constraints: const BoxConstraints(minHeight: 104),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: AppColors.surface.withValues(alpha: 0.95),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: AppColors.border, width: 1.5),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title,
                style:
                    const TextStyle(fontSize: 15, fontWeight: FontWeight.w900)),
            const SizedBox(height: 4),
            Text(subtitle,
                style: const TextStyle(
                    fontSize: 12, color: AppColors.textSecondary)),
            if (best > 0) ...[
              const SizedBox(height: 6),
              Text('Rekor: $best',
                  style: const TextStyle(
                      fontSize: 12, fontWeight: FontWeight.w800)),
            ],
          ],
        ),
      ),
    );
  }
}

class _RoundIconBtn extends StatelessWidget {
  final IconData icon;
  final Color color;
  final VoidCallback onTap;

  const _RoundIconBtn({
    required this.icon,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return BumpTapScale(
      onTap: onTap,
      child: Container(
        width: 36,
        height: 36,
        decoration: BoxDecoration(
          color: AppColors.surfaceLight,
          shape: BoxShape.circle,
          border: Border.all(color: AppColors.border),
        ),
        child: Icon(icon, color: color, size: 19),
      ),
    );
  }
}

class _StatusPill extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String text;

  const _StatusPill({
    required this.icon,
    required this.color,
    required this.text,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
      decoration: BoxDecoration(
        color: AppColors.surface.withValues(alpha: 0.9),
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: color.withValues(alpha: 0.45)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: color),
          const SizedBox(width: 5),
          Text(
            text,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w800,
              color: AppColors.textPrimary,
            ),
          ),
        ],
      ),
    );
  }
}

class _GeoGridPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final linePaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.045)
      ..strokeWidth = 1.0;

    const step = 44.0;
    for (double x = 0; x < size.width; x += step) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), linePaint);
    }
    for (double y = 0; y < size.height; y += step) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
    }

    // Soft dashed arcs linking featured regions
    final arcPaint = Paint()
      ..color = AppColors.gold.withValues(alpha: 0.16)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.3;

    final p1 = Offset(size.width * 0.24, size.height * 0.14);
    final p2 = Offset(size.width * 0.46, size.height * 0.25);
    final p3 = Offset(size.width * 0.76, size.height * 0.18);
    final p4 = Offset(size.width * 0.32, size.height * 0.44);

    final path = Path()
      ..moveTo(p1.dx, p1.dy)
      ..quadraticBezierTo(size.width * 0.36, size.height * 0.06, p2.dx, p2.dy)
      ..quadraticBezierTo(size.width * 0.62, size.height * 0.10, p3.dx, p3.dy)
      ..moveTo(p2.dx, p2.dy)
      ..quadraticBezierTo(size.width * 0.42, size.height * 0.36, p4.dx, p4.dy);

    for (final metric in path.computeMetrics()) {
      for (double d = 0; d < metric.length; d += 12) {
        canvas.drawPath(metric.extractPath(d, d + 6), arcPaint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
