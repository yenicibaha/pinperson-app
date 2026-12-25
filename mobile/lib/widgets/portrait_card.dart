import 'package:flutter/material.dart';
import '../config/app_config.dart';
import '../models/celebrity.dart';
import '../theme/app_theme.dart';

class PortraitCard extends StatelessWidget {
  final PublicRoundPrompt prompt;
  final String serverUrl;
  final RevealedAnswer? revealedAnswer;
  final double height;

  const PortraitCard({
    super.key,
    required this.prompt,
    required this.serverUrl,
    this.revealedAnswer,
    this.height = 178,
  });

  @override
  Widget build(BuildContext context) {
    final fullUrl = AppConfig.resolvePortraitUrl(serverUrl, prompt.portraitUrl);
    final showName = revealedAnswer?.name ?? prompt.name;
    final showYear = revealedAnswer?.birthYear ?? prompt.birthYear;
    final isHidden = prompt.faceOnly && revealedAnswer == null;

    return Container(
      height: height,
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: isHidden ? AppColors.gold.withValues(alpha: 0.5) : AppColors.border,
          width: isHidden ? 1.5 : 1,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: Row(
        children: [
          // Headshot portrait (top-aligned to avoid club crests/jerseys!)
          GestureDetector(
            onTap: fullUrl.isEmpty ? null : () => _showFullPortrait(context, fullUrl),
            child: Stack(
              children: [
                SizedBox(
                  width: height * 0.86,
                  height: height,
                  child: fullUrl.isEmpty
                      ? _FallbackMonogram(label: showName ?? '?')
                      : Image.network(
                          fullUrl,
                          fit: BoxFit.cover,
                          // Headshot alignment focuses on face & keeps jersey logos out
                          alignment: const Alignment(0, -0.55),
                          errorBuilder: (_, _, _) =>
                              _FallbackMonogram(label: showName ?? '?'),
                          loadingBuilder: (context, child, progress) {
                            if (progress == null) return child;
                            return Container(
                              color: AppColors.surfaceLight,
                              child: const Center(
                                child: SizedBox(
                                  width: 24,
                                  height: 24,
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                ),
                              ),
                            );
                          },
                        ),
                ),
                Positioned(
                  bottom: 6,
                  right: 6,
                  child: Container(
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.6),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Icon(Icons.zoom_in_rounded, size: 14, color: Colors.white),
                  ),
                ),
              ],
            ),
          ),
          // Info panel
          Expanded(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 12, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  // Category + Mode badges
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      _Pill(
                        label: '${prompt.categoryEmoji} ${prompt.categoryLabelTr}',
                        color: prompt.category == 'football'
                            ? AppColors.primary
                            : AppColors.info,
                      ),
                      if (prompt.faceOnly)
                        const _Pill(
                          label: 'Yüz Modu • 1.25×',
                          color: AppColors.gold,
                        ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  if (isHidden) ...[
                    const Text(
                      'Bu kişi nerede doğdu?',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                        color: AppColors.textPrimary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    const Text(
                      'İsim ve doğum yılı gizli! Fotoğrafa bakıp tahminini haritada işaretle.',
                      style: TextStyle(
                        fontSize: 12,
                        color: AppColors.textSecondary,
                        height: 1.3,
                      ),
                    ),
                  ] else ...[
                    Text(
                      showName ?? '',
                      style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                        color: AppColors.textPrimary,
                        height: 1.15,
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 6),
                    Text(
                      revealedAnswer != null
                          ? '${revealedAnswer!.isOrigin ? 'Aile kökeni' : 'Doğum'}: ${revealedAnswer!.placeLabel}'
                          : prompt.asksOrigin
                              ? 'Ailesinin kökeni hangi ülke? (doğduğu ülke dışında)'
                              : 'Doğduğu şehir/ülke neresi?',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight:
                            revealedAnswer != null ? FontWeight.w700 : FontWeight.w500,
                        color: revealedAnswer != null
                            ? AppColors.gold
                            : AppColors.textSecondary,
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (showYear != null && showYear > 0) ...[
                      const SizedBox(height: 4),
                      Text(
                        'Doğum Yılı: $showYear',
                        style: const TextStyle(
                          fontSize: 11,
                          color: AppColors.textMuted,
                        ),
                      ),
                    ],
                  ],
                  if (revealedAnswer != null) ...[
                    const Spacer(),
                    InkWell(
                      onTap: () => _showAttribution(context, revealedAnswer!.attribution),
                      borderRadius: BorderRadius.circular(6),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.info_outline_rounded,
                              size: 13, color: AppColors.textMuted),
                          const SizedBox(width: 4),
                          Flexible(
                            child: Text(
                              revealedAnswer!.attribution.license,
                              style: const TextStyle(
                                fontSize: 10,
                                color: AppColors.textMuted,
                                decoration: TextDecoration.underline,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  void _showFullPortrait(BuildContext context, String url) {
    showDialog<void>(
      context: context,
      builder: (_) => Dialog(
        backgroundColor: Colors.transparent,
        child: Stack(
          alignment: Alignment.topRight,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(18),
              child: Image.network(
                url,
                fit: BoxFit.contain,
                errorBuilder: (_, _, _) => const SizedBox(
                  height: 240,
                  child: _FallbackMonogram(label: '?'),
                ),
              ),
            ),
            IconButton(
              onPressed: () => Navigator.of(context).pop(),
              icon: const CircleAvatar(
                backgroundColor: Colors.black54,
                child: Icon(Icons.close_rounded, color: Colors.white),
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showAttribution(BuildContext context, ImageAttribution attr) {
    showDialog<void>(
      context: context,
      builder: (_) => AlertDialog(
        backgroundColor: AppColors.surface,
        title: const Text('Görsel Kaynağı'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Fotoğrafçı / Kaynak: ${attr.author}',
                style: const TextStyle(fontSize: 13)),
            const SizedBox(height: 6),
            Text('Lisans: ${attr.license}', style: const TextStyle(fontSize: 13)),
            const SizedBox(height: 6),
            Text('URL: ${attr.sourceUrl}',
                style: const TextStyle(fontSize: 11, color: AppColors.textMuted)),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Kapat'),
          ),
        ],
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  final String label;
  final Color color;

  const _Pill({required this.label, required this.color});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.16),
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: color.withValues(alpha: 0.45)),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 10.5,
          fontWeight: FontWeight.w700,
          color: color,
        ),
      ),
    );
  }
}

class _FallbackMonogram extends StatelessWidget {
  final String label;
  const _FallbackMonogram({required this.label});

  @override
  Widget build(BuildContext context) {
    final trimmed = label.trim();
    final initial = trimmed.isNotEmpty ? trimmed[0].toUpperCase() : '?';
    return Container(
      color: AppColors.surfaceLight,
      child: Center(
        child: Text(
          initial,
          style: const TextStyle(
            fontSize: 44,
            fontWeight: FontWeight.w800,
            color: AppColors.primary,
          ),
        ),
      ),
    );
  }
}
