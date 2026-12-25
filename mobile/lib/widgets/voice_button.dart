import 'dart:async';
import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// Plays a recording as soon as it appears; tapping plays it again.
class VoiceButton extends StatefulWidget {
  final String url;
  final String? language;

  /// Tests have no audio plugin.
  @visibleForTesting
  static bool silent = false;

  const VoiceButton({super.key, required this.url, this.language});

  @override
  State<VoiceButton> createState() => _VoiceButtonState();
}

class _VoiceButtonState extends State<VoiceButton> {
  AudioPlayer? _player;
  StreamSubscription<PlayerState>? _sub;
  bool _playing = false;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    if (VoiceButton.silent) return;
    final p = _player = AudioPlayer();
    _sub = p.onPlayerStateChanged.listen((s) {
      if (mounted) setState(() => _playing = s == PlayerState.playing);
    });
    _play();
  }

  @override
  void didUpdateWidget(covariant VoiceButton old) {
    super.didUpdateWidget(old);
    if (old.url != widget.url) _play();
  }

  @override
  void dispose() {
    _sub?.cancel();
    _player?.dispose();
    super.dispose();
  }

  Future<void> _play() async {
    final p = _player;
    if (p == null) return;
    _failed = false;
    try {
      await p.stop();
      await p.play(UrlSource(widget.url, mimeType: 'audio/mpeg'));
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    }
  }

  @override
  Widget build(BuildContext context) => Material(
        color: AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(
              color: _playing ? AppColors.primary : AppColors.border, width: 2),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: _play,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Icon(
                    _playing ? Icons.graphic_eq_rounded : Icons.volume_up_rounded,
                    size: 40,
                    color: AppColors.primary),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(widget.language ?? 'Hangi dili duyuyorsun?',
                          style: const TextStyle(
                              fontSize: 18, fontWeight: FontWeight.w900)),
                      Text(
                          _failed
                              ? 'Ses açılamadı, dokunup tekrar dene'
                              : _playing
                                  ? 'Çalıyor…'
                                  : 'Tekrar dinlemek için dokun',
                          style: const TextStyle(
                              fontSize: 12.5, color: AppColors.textSecondary)),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      );
}
