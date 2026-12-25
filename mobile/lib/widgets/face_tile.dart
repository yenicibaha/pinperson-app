import 'package:flutter/material.dart';
import '../config/app_config.dart';
import '../theme/app_theme.dart';

class FaceTile extends StatelessWidget {
  final String serverUrl;
  final String? path;
  final int index;

  /// Shown once the round is over.
  final String? name;
  final Color edge;
  final VoidCallback? onTap;

  const FaceTile({
    super.key,
    required this.serverUrl,
    required this.path,
    required this.index,
    required this.edge,
    this.name,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: name ?? '${index + 1}. yüz',
        child: GestureDetector(
          onTap: onTap,
          child: Container(
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: edge, width: 3),
            ),
            child: Stack(
              fit: StackFit.expand,
              children: [
                Image.network(
                  AppConfig.resolvePortraitUrl(serverUrl, path),
                  fit: BoxFit.cover,
                  alignment: const Alignment(0, -0.6),
                  errorBuilder: (_, _, _) => const ColoredBox(
                    color: AppColors.surfaceLight,
                    child: Center(child: Icon(Icons.person_rounded, size: 40)),
                  ),
                ),
                if (name != null)
                  Align(
                    alignment: Alignment.bottomCenter,
                    child: Container(
                      width: double.infinity,
                      color: Colors.black87,
                      padding: const EdgeInsets.all(6),
                      child: Text(name!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                              fontSize: 12, fontWeight: FontWeight.w800)),
                    ),
                  ),
              ],
            ),
          ),
        ),
      );
}
