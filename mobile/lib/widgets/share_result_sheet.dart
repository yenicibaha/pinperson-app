import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../models/celebrity.dart';
import '../models/game_models.dart';
import '../theme/app_theme.dart';

String buildEmojiShareText({
  required String title,
  required int totalScore,
  required int maxScore,
  required List<GuessResult> results,
  String? challengeCode,
}) {
  final buf = StringBuffer();
  buf.writeln('🌍 $title — ${formatNumber(totalScore)} / ${formatNumber(maxScore)}');
  for (final r in results) {
    final dist = formatDistanceKm(r.distanceKm);
    buf.writeln('${r.answer.category == 'football' ? '⚽' : '🎬'} ${r.distanceEmoji} $dist');
  }
  if (challengeCode != null && challengeCode.isNotEmpty) {
    buf.writeln('Beni geçebilir misin? Meydan Okuma Kodu: $challengeCode');
  } else {
    buf.writeln('Sen kaç km yaklaşırsın? #PinPerson');
  }
  return buf.toString().trim();
}

Future<void> copyTextWithFeedback(BuildContext context, String text, String msg) async {
  await Clipboard.setData(ClipboardData(text: text));
  if (!context.mounted) return;
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Row(
        children: [
          const Icon(Icons.check_circle_rounded, color: AppColors.primary, size: 18),
          const SizedBox(width: 8),
          Text(msg),
        ],
      ),
      duration: const Duration(seconds: 2),
    ),
  );
}
