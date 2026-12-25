import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../models/celebrity.dart';
import '../services/api_service.dart';
import '../services/local_prefs_service.dart';
import '../theme/app_theme.dart';
import '../widgets/festive.dart';
import '../widgets/bump_button.dart';

class SettingsCreditsScreen extends StatefulWidget {
  final LocalPrefsService prefs;
  final ApiService api;

  const SettingsCreditsScreen({
    super.key,
    required this.prefs,
    required this.api,
  });

  @override
  State<SettingsCreditsScreen> createState() => _SettingsCreditsScreenState();
}

class _SettingsCreditsScreenState extends State<SettingsCreditsScreen> {
  late final TextEditingController _nickCtrl;
  late final TextEditingController _urlCtrl;
  bool _testing = false;
  String? _testResult;
  bool _testOk = false;
  List<CreditEntry>? _credits;
  bool _loadingCredits = false;

  @override
  void initState() {
    super.initState();
    _nickCtrl = TextEditingController(text: widget.prefs.nickname);
    _urlCtrl = TextEditingController(text: widget.prefs.serverUrl);
  }

  @override
  void dispose() {
    _nickCtrl.dispose();
    _urlCtrl.dispose();
    super.dispose();
  }

  Future<void> _saveAndTest() async {
    await widget.prefs.setNickname(_nickCtrl.text);
    await widget.prefs.setServerUrl(_urlCtrl.text);
    setState(() {
      _testing = true;
      _testResult = null;
    });
    try {
      final health = await widget.api.checkHealth();
      setState(() {
        _testOk = true;
        _testResult =
            'Bağlantı başarılı! ${health.celebritiesCount} ünlü (${health.footballCount} futbol, ${health.hollywoodCount} Hollywood) • DB: ${health.storage}';
      });
    } catch (e) {
      setState(() {
        _testOk = false;
        _testResult = e.toString();
      });
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  Future<void> _loadCredits() async {
    setState(() => _loadingCredits = true);
    try {
      final list = await widget.api.fetchCredits();
      if (!mounted) return;
      setState(() => _credits = list);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _loadingCredits = false);
    }
  }

  Future<void> _deleteData() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: AppColors.surface,
        title: const Text('Verilerin silinsin mi?'),
        content: const Text(
            'Skorların, ELO puanın ve takma adın sunucudan; ayarların bu cihazdan silinir. Geri alınamaz.'),
        actions: [
          TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Vazgeç')),
          TextButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Kalıcı olarak sil',
                  style: TextStyle(color: AppColors.danger))),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    try {
      await widget.api.ensureIdentity(widget.prefs);
      await widget.api.deleteMe(widget.prefs);
      await widget.prefs.eraseAll();
      messenger.showSnackBar(const SnackBar(content: Text('Verilerin silindi.')));
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Ayarlar & Kaynaklar')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text('Oyuncu Profili',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          TextField(
            controller: _nickCtrl,
            maxLength: 24,
            decoration: const InputDecoration(
              labelText: 'Takma Ad',
              prefixIcon: Icon(Icons.person_outline_rounded),
              counterText: '',
            ),
          ),
          const SizedBox(height: 18),
          const Text('Harita Stili',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: MapStyleKind.values.map((style) {
              final selected = widget.prefs.mapStyle == style;
              return ChoiceChip(
                label: Text(style.labelTr),
                selected: selected,
                onSelected: (_) async {
                  HapticFeedback.selectionClick();
                  await widget.prefs.setMapStyle(style);
                  setState(() {});
                },
                selectedColor: AppColors.primary.withValues(alpha: 0.22),
                side: BorderSide(
                    color: selected ? AppColors.primary : AppColors.border,
                    width: 1.4),
                labelStyle: TextStyle(
                  color: selected ? AppColors.primary : AppColors.textPrimary,
                  fontWeight: FontWeight.w800,
                ),
              );
            }).toList(),
          ),
          const SizedBox(height: 18),
          if (newYearSeason()) ...[
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('🎄 Yılbaşı teması',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
              value: widget.prefs.festive,
              onChanged: (v) async {
                await widget.prefs.setFestive(v);
                if (mounted) setState(() {});
              },
            ),
            const SizedBox(height: 10),
          ],
          const Text('Sunucu Bağlantısı',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          TextField(
            controller: _urlCtrl,
            keyboardType: TextInputType.url,
            decoration: const InputDecoration(
              labelText: 'Sunucu URL',
              hintText: 'https://pinperson.com',
              prefixIcon: Icon(Icons.dns_rounded),
            ),
          ),
          const SizedBox(height: 12),
          BumpButton(
            onPressed: _testing ? null : _saveAndTest,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (_testing)
                  const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Color(0xFF041A0E),
                    ),
                  )
                else
                  const Icon(Icons.wifi_tethering_rounded, size: 20),
                const SizedBox(width: 8),
                const Text('Kaydet & Bağlantıyı Test Et'),
              ],
            ),
          ),
          if (_testResult != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: (_testOk ? AppColors.primary : AppColors.danger)
                    .withValues(alpha: 0.14),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: _testOk ? AppColors.primary : AppColors.danger,
                ),
              ),
              child: Text(
                _testResult!,
                style: TextStyle(
                  fontSize: 12.5,
                  color: _testOk ? AppColors.primary : AppColors.danger,
                ),
              ),
            ),
          ],
          const SizedBox(height: 22),
          const Text('Verilerim',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900)),
          const SizedBox(height: 6),
          const Text(
            'Üyelik yok: sunucuda yalnızca rastgele bir oyuncu numarası, takma adın ve skorların durur. Takma adın ve skorun sıralamada herkese görünür.',
            style: TextStyle(
                fontSize: 13, color: AppColors.textSecondary, height: 1.4),
          ),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: _deleteData,
              child: const Text('Verilerimi sil',
                  style: TextStyle(color: AppColors.danger)),
            ),
          ),
          const SizedBox(height: 16),
          const Text('Görsel Kaynakları & Yasal Bildirim',
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: AppColors.border),
            ),
            child: const Text(
              'Bu uygulama bağımsız bir coğrafya ve genel kültür oyunudur; hiçbir sporcu, oyuncu, kulüp, lig veya ajans tarafından desteklenmez veya onaylanmaz. Veriler Wikidata (CC0) ve görseller Wikimedia Commons özgür lisanslı kaynaklarından derlenmiştir.',
              style: TextStyle(
                fontSize: 12,
                color: AppColors.textSecondary,
                height: 1.4,
              ),
            ),
          ),
          const SizedBox(height: 10),
          if (_credits == null)
            OutlinedButton.icon(
              onPressed: _loadingCredits ? null : _loadCredits,
              icon: const Icon(Icons.list_alt_rounded),
              label: Text(_loadingCredits
                  ? 'Yükleniyor...'
                  : 'Tüm Görsel Atıflarını Göster'),
            )
          else
            ..._credits!.map(
              (c) => Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('${c.name} (${c.license})',
                        style: const TextStyle(
                            fontSize: 12.5, fontWeight: FontWeight.w800)),
                    Text(c.author,
                        style: const TextStyle(
                            fontSize: 11, color: AppColors.textSecondary)),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
