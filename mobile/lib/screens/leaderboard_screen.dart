import 'package:flutter/material.dart';
import '../models/game_models.dart';
import '../services/api_service.dart';
import '../theme/app_theme.dart';

class LeaderboardScreen extends StatefulWidget {
  final ApiService api;
  const LeaderboardScreen({super.key, required this.api});

  @override
  State<LeaderboardScreen> createState() => _LeaderboardScreenState();
}

class _LeaderboardScreenState extends State<LeaderboardScreen> {
  bool _loading = true;
  String? _error;
  String _dateKey = '';
  List<DailyLeaderboardEntry> _daily = const [];
  List<EloLeaderboardEntry> _elo = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.fetchLeaderboards();
      if (!mounted) return;
      setState(() {
        _dateKey = res.dateKey;
        _daily = res.daily;
        _elo = res.elo;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Sıralama'),
          actions: [
            IconButton(onPressed: _load, icon: const Icon(Icons.refresh_rounded)),
          ],
          bottom: const TabBar(
            indicatorColor: AppColors.primary,
            labelColor: AppColors.primary,
            unselectedLabelColor: AppColors.textMuted,
            tabs: [
              Tab(text: 'Günlük 5'),
              Tab(text: '1v1 ELO'),
            ],
          ),
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        _error!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: AppColors.danger),
                      ),
                    ),
                  )
                : TabBarView(
                    children: [
                      _buildDailyTab(),
                      _buildEloTab(),
                    ],
                  ),
      ),
    );
  }

  Widget _buildDailyTab() {
    if (_daily.isEmpty) {
      return Center(
        child: Text(
          'Bugün ($_dateKey) henüz skor kaydedilmedi.\nİlk lider sen ol!',
          textAlign: TextAlign.center,
          style: const TextStyle(color: AppColors.textSecondary),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.all(14),
      itemCount: _daily.length,
      itemBuilder: (_, idx) {
        final item = _daily[idx];
        return _RankTile(
          rank: idx + 1,
          title: item.nickname,
          subtitle: 'Ort. hata: ${formatDistanceKm(item.avgDistanceKm)}',
          trailing: formatNumber(item.totalScore),
          accent: idx == 0 ? AppColors.gold : AppColors.primary,
        );
      },
    );
  }

  Widget _buildEloTab() {
    if (_elo.isEmpty) {
      return const Center(
        child: Text(
          'Henüz tamamlanmış 1v1 düello yok.',
          style: TextStyle(color: AppColors.textSecondary),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.all(14),
      itemCount: _elo.length,
      itemBuilder: (_, idx) {
        final item = _elo[idx];
        return _RankTile(
          rank: idx + 1,
          title: item.nickname,
          subtitle: '${item.wins}G • ${item.losses}M',
          trailing: '${item.elo} ELO',
          accent: idx == 0 ? AppColors.gold : AppColors.opponent,
        );
      },
    );
  }
}

class _RankTile extends StatelessWidget {
  final int rank;
  final String title;
  final String subtitle;
  final String trailing;
  final Color accent;

  const _RankTile({
    required this.rank,
    required this.title,
    required this.subtitle,
    required this.trailing,
    required this.accent,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: rank == 1 ? AppColors.gold : AppColors.border),
      ),
      child: Row(
        children: [
          Container(
            width: 30,
            height: 30,
            decoration: BoxDecoration(
              color: accent.withValues(alpha: 0.16),
              shape: BoxShape.circle,
            ),
            child: Center(
              child: Text(
                '$rank',
                style: TextStyle(fontWeight: FontWeight.w800, color: accent),
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title,
                    style: const TextStyle(
                        fontSize: 15, fontWeight: FontWeight.w700)),
                Text(subtitle,
                    style: const TextStyle(
                        fontSize: 12, color: AppColors.textSecondary)),
              ],
            ),
          ),
          Text(
            trailing,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w800,
              color: accent,
            ),
          ),
        ],
      ),
    );
  }
}
