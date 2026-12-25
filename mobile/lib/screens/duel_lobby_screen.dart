import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/duel_socket_service.dart';
import '../services/local_prefs_service.dart';
import '../widgets/category_picker.dart';
import '../theme/app_theme.dart';
import '../widgets/bump_button.dart';
import '../widgets/share_result_sheet.dart';
import 'duel_game_screen.dart';

class DuelLobbyScreen extends StatefulWidget {
  final DuelSocketService duel;
  final LocalPrefsService prefs;

  const DuelLobbyScreen({
    super.key,
    required this.duel,
    required this.prefs,
  });

  @override
  State<DuelLobbyScreen> createState() => _DuelLobbyScreenState();
}

class _DuelLobbyScreenState extends State<DuelLobbyScreen> {
  String _category = 'all';

  /// 'map' plays the picked categories; the others are modes of their own.
  String _mode = 'map';

  static const _modes = {
    'map': ('📍 Haritada bul', ''),
    'lang': ('🎧 Hangi Dil?', 'Sesi dinle, dilin konuşulduğu yere pin at. Tur 30 saniye.'),
    'who': ('🧩 Ters Oyna', 'Haritadaki yerde doğan kişiyi 4 yüzden seç. İkiniz de bilirseniz hızlı olan hasar verir.'),
    'tr_il': ('🇹🇷 Türkiye İl Avı', 'Türkiye doğumlu ünlüler. Doğduğu şehri bul.'),
  };

  String get _playCategory => _mode == 'map' ? _category : _mode;
  bool get _playFaceOnly => _faceOnly && _mode != 'lang' && _mode != 'who';
  bool _faceOnly = false;
  final _codeController = TextEditingController();
  bool _navigatedToGame = false;

  @override
  void initState() {
    super.initState();
    widget.duel.addListener(_onDuelState);
  }

  @override
  void dispose() {
    widget.duel.removeListener(_onDuelState);
    _codeController.dispose();
    super.dispose();
  }

  void _onDuelState() {
    if (!mounted) return;
    if ((widget.duel.phase == DuelPhase.playing ||
            widget.duel.phase == DuelPhase.roundResult) &&
        !_navigatedToGame) {
      _navigatedToGame = true;
      Navigator.of(context)
          .push(
            MaterialPageRoute(
              builder: (_) =>
                  DuelGameScreen(duel: widget.duel, prefs: widget.prefs),
            ),
          )
          .then((_) {
        _navigatedToGame = false;
      });
    }
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final duel = widget.duel;

    return Scaffold(
      appBar: AppBar(title: const Text('1v1 Canlı Düello')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [
                    AppColors.opponent.withValues(alpha: 0.28),
                    AppColors.surface,
                  ],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(22),
                border: Border.all(
                  color: AppColors.opponent.withValues(alpha: 0.55),
                  width: 1.5,
                ),
              ),
              child: const Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(Icons.bolt_rounded, color: AppColors.gold, size: 22),
                      SizedBox(width: 6),
                      Text(
                        '6.000 HP Arena',
                        style: TextStyle(
                            fontSize: 18, fontWeight: FontWeight.w900),
                      ),
                    ],
                  ),
                  SizedBox(height: 6),
                  Text(
                    'Daha yakın pin atan rakibine puan farkı kadar hasar verir! 4. turdan sonra 1.5× ve 6. turdan sonra 2× hasar çarpanı açılır.',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: AppColors.textSecondary,
                      height: 1.4,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            const Text('Oyun modu',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final MapEntry(:key, :value) in _modes.entries)
                  ChoiceChip(
                    label: Text(value.$1),
                    selected: _mode == key,
                    onSelected: (_) => setState(() => _mode = key),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            if (_mode == 'map')
              CategoryPicker(
                value: _category,
                onChanged: (c) => setState(() => _category = c),
              )
            else
              Text(_modes[_mode]!.$2,
                  style: const TextStyle(
                      fontSize: 13, color: AppColors.textSecondary)),
            const SizedBox(height: 12),
            if (_mode != 'lang' && _mode != 'who') Material(
              color: AppColors.surface,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: const BorderSide(color: AppColors.border, width: 1.5),
              ),
              clipBehavior: Clip.antiAlias,
              child: SwitchListTile(
                value: _faceOnly,
                onChanged: (v) {
                  HapticFeedback.selectionClick();
                  setState(() => _faceOnly = v);
                },
                activeThumbColor: AppColors.gold,
                title: const Text(
                  'Yüz Modu (İsim Gizli)',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                ),
                subtitle: const Text(
                  'Sadece fotoğrafa bakarak yarış',
                  style: TextStyle(fontSize: 12, color: AppColors.textSecondary),
                ),
              ),
            ),
            const SizedBox(height: 18),

            if (duel.phase == DuelPhase.searching ||
                duel.phase == DuelPhase.connecting)
              _buildSearchingCard(duel)
            else if (duel.phase == DuelPhase.waitingRoom)
              _buildWaitingRoomCard(duel)
            else ...[
              BumpButton(
                onPressed: () => duel.startQuickMatch(
                  category: _playCategory,
                  faceOnly: _playFaceOnly,
                ),
                child: const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.flash_on_rounded, size: 20),
                    SizedBox(width: 6),
                    Text('HIZLI EŞLEŞME (1v1)'),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              BumpButton(
                color: AppColors.gold,
                shadowColor: AppColors.goldDark,
                textColor: Colors.white,
                onPressed: () => duel.createPrivateRoom(
                  category: _playCategory,
                  faceOnly: _playFaceOnly,
                ),
                child: const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.group_add_rounded, size: 20),
                    SizedBox(width: 6),
                    Text('ARKADAŞIN İÇİN ODA KUR'),
                  ],
                ),
              ),
            ],

            if (duel.phase == DuelPhase.error && duel.errorMessage != null) ...[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.danger.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(14),
                  border:
                      Border.all(color: AppColors.danger.withValues(alpha: 0.5)),
                ),
                child: Text(
                  duel.errorMessage!,
                  style:
                      const TextStyle(color: AppColors.danger, fontSize: 12.5),
                ),
              ),
            ],

            const SizedBox(height: 22),
            const Divider(color: AppColors.border),
            const SizedBox(height: 14),
            const Text('Özel Odaya Katıl',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _codeController,
                    textCapitalization: TextCapitalization.characters,
                    maxLength: 6,
                    decoration: const InputDecoration(
                      hintText: '6 haneli oda kodu',
                      counterText: '',
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                SizedBox(
                  width: 112,
                  child: BumpButton(
                    color: AppColors.opponent,
                    shadowColor: AppColors.opponentDark,
                    textColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 14),
                    onPressed: () {
                      final code = _codeController.text.trim();
                      if (code.length < 4) return;
                      duel.joinPrivateRoom(code);
                    },
                    child: const Text('Katıl'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSearchingCard(DuelSocketService duel) {
    return Container(
      padding: const EdgeInsets.all(22),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(
            color: AppColors.primary.withValues(alpha: 0.6), width: 1.5),
      ),
      child: Column(
        children: [
          const CircularProgressIndicator(color: AppColors.primary),
          const SizedBox(height: 14),
          const Text(
            'Rakip aranıyor...',
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900),
          ),
          const SizedBox(height: 4),
          const Text(
            'Uygun oyuncuyla eşleşme kuruluyor, birazdan arena açılacak.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12.5, color: AppColors.textSecondary),
          ),
          const SizedBox(height: 12),
          TextButton(
            onPressed: () => duel.cancelSearch(),
            child: const Text('İptal Et',
                style: TextStyle(
                    color: AppColors.danger, fontWeight: FontWeight.w800)),
          ),
        ],
      ),
    );
  }

  Widget _buildWaitingRoomCard(DuelSocketService duel) {
    final code = duel.roomCode ?? '------';
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(22),
        border: Border.all(color: AppColors.gold, width: 1.6),
      ),
      child: Column(
        children: [
          const Text(
            'ODA KODU',
            style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w800,
                letterSpacing: 1.5,
                color: AppColors.textMuted),
          ),
          const SizedBox(height: 6),
          SelectableText(
            code,
            style: const TextStyle(
              fontSize: 36,
              fontWeight: FontWeight.w900,
              letterSpacing: 5,
              color: AppColors.gold,
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Bu kodu arkadaşına gönder. Katıldığında maç otomatik başlar!',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 12, color: AppColors.textSecondary),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: BumpButton(
                  onPressed: () => copyTextWithFeedback(
                    context,
                    code,
                    'Oda kodu kopyalandı: $code',
                  ),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.copy_rounded, size: 18),
                      SizedBox(width: 6),
                      Text('Kodu Kopyala'),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 8),
              TextButton(
                onPressed: () => duel.leaveMatch(),
                child: const Text('Kapat',
                    style: TextStyle(
                        color: AppColors.danger, fontWeight: FontWeight.w800)),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
