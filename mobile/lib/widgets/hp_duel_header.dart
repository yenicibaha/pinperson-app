import 'package:flutter/material.dart';
import '../models/game_models.dart';
import '../theme/app_theme.dart';

class HpDuelHeader extends StatelessWidget {
  final DuelPlayerState? self;
  final DuelPlayerState? opponent;
  final int roundNumber;
  final double multiplier;
  final int remainingSec;
  final int durationSec;
  final bool selfLocked;
  final bool opponentLocked;
  final int maxHp;

  const HpDuelHeader({
    super.key,
    required this.self,
    required this.opponent,
    required this.roundNumber,
    required this.multiplier,
    required this.remainingSec,
    required this.durationSec,
    required this.selfLocked,
    required this.opponentLocked,
    this.maxHp = 6000,
  });

  @override
  Widget build(BuildContext context) {
    final timerRatio = durationSec > 0 ? (remainingSec / durationSec).clamp(0.0, 1.0) : 0.0;
    final urgent = remainingSec <= 5;

    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          Row(
            children: [
              // Self HP
              Expanded(
                child: _PlayerHpBar(
                  name: self?.nickname ?? 'Sen',
                  hp: self?.hp ?? maxHp,
                  maxHp: maxHp,
                  color: AppColors.primary,
                  lockedIn: selfLocked,
                  alignRight: false,
                ),
              ),
              // Center Round + Timer + Multiplier
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10),
                child: Column(
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: urgent
                            ? AppColors.danger.withValues(alpha: 0.2)
                            : AppColors.surfaceLight,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(
                          color: urgent ? AppColors.danger : AppColors.border,
                        ),
                      ),
                      child: Text(
                        '${remainingSec}s',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          color: urgent ? AppColors.danger : AppColors.textPrimary,
                        ),
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      'T$roundNumber • $multiplier×',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        color: multiplier > 1.0 ? AppColors.gold : AppColors.textMuted,
                      ),
                    ),
                  ],
                ),
              ),
              // Opponent HP
              Expanded(
                child: _PlayerHpBar(
                  name: opponent?.nickname ?? 'Rakip',
                  hp: opponent?.hp ?? maxHp,
                  maxHp: maxHp,
                  color: AppColors.opponent,
                  lockedIn: opponentLocked,
                  alignRight: true,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(99),
            child: LinearProgressIndicator(
              value: timerRatio,
              minHeight: 4,
              backgroundColor: AppColors.surfaceLight,
              valueColor: AlwaysStoppedAnimation<Color>(
                urgent ? AppColors.danger : AppColors.primary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _PlayerHpBar extends StatelessWidget {
  final String name;
  final int hp;
  final int maxHp;
  final Color color;
  final bool lockedIn;
  final bool alignRight;

  const _PlayerHpBar({
    required this.name,
    required this.hp,
    required this.maxHp,
    required this.color,
    required this.lockedIn,
    required this.alignRight,
  });

  @override
  Widget build(BuildContext context) {
    final ratio = maxHp > 0 ? (hp / maxHp).clamp(0.0, 1.0) : 0.0;
    return Column(
      crossAxisAlignment: alignRight ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment:
              alignRight ? MainAxisAlignment.end : MainAxisAlignment.start,
          children: [
            if (!alignRight && lockedIn)
              const Padding(
                padding: EdgeInsets.only(right: 4),
                child: Icon(Icons.check_circle_rounded, size: 13, color: AppColors.primary),
              ),
            Flexible(
              child: Text(
                name,
                style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                overflow: TextOverflow.ellipsis,
              ),
            ),
            if (alignRight && lockedIn)
              const Padding(
                padding: EdgeInsets.only(left: 4),
                child: Icon(Icons.check_circle_rounded, size: 13, color: AppColors.opponent),
              ),
          ],
        ),
        const SizedBox(height: 4),
        ClipRRect(
          borderRadius: BorderRadius.circular(99),
          child: Transform.scale(
            scaleX: alignRight ? -1 : 1,
            child: LinearProgressIndicator(
              value: ratio,
              minHeight: 7,
              backgroundColor: AppColors.surfaceLight,
              valueColor: AlwaysStoppedAnimation<Color>(
                ratio < 0.25 ? AppColors.danger : color,
              ),
            ),
          ),
        ),
        const SizedBox(height: 3),
        Text(
          '${formatNumber(hp)} HP',
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w700,
            color: ratio < 0.25 ? AppColors.danger : AppColors.textSecondary,
          ),
        ),
      ],
    );
  }
}
