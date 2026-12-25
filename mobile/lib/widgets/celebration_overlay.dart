import 'dart:math';
import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

/// Pure-Flutter confetti burst overlay for Bullseye, high scores, and Duel wins.
class ConfettiBurstOverlay extends StatefulWidget {
  final int triggerKey;

  const ConfettiBurstOverlay({super.key, required this.triggerKey});

  @override
  State<ConfettiBurstOverlay> createState() => _ConfettiBurstOverlayState();
}

class _ConfettiBurstOverlayState extends State<ConfettiBurstOverlay>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;
  final List<_Particle> _particles = [];
  final _rnd = Random();

  static const _palette = [
    AppColors.primary,
    AppColors.gold,
    AppColors.danger,
    AppColors.opponent,
    AppColors.info,
    Colors.white,
  ];

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1450),
    );
    if (widget.triggerKey > 0) _burst();
  }

  @override
  void didUpdateWidget(covariant ConfettiBurstOverlay oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.triggerKey != oldWidget.triggerKey && widget.triggerKey > 0) {
      _burst();
    }
  }

  void _burst() {
    _particles.clear();
    for (var i = 0; i < 46; i++) {
      final angle = -pi / 2 + (_rnd.nextDouble() - 0.5) * pi * 1.15;
      final speed = 180 + _rnd.nextDouble() * 340;
      _particles.add(
        _Particle(
          vx: cos(angle) * speed,
          vy: sin(angle) * speed,
          size: 5 + _rnd.nextDouble() * 6,
          spin: (_rnd.nextDouble() - 0.5) * 10,
          color: _palette[i % _palette.length],
          isCircle: i % 3 == 0,
        ),
      );
    }
    _ctrl.forward(from: 0);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: _ctrl,
        builder: (_, _) {
          if (!_ctrl.isAnimating || _particles.isEmpty) {
            return const SizedBox.shrink();
          }
          return CustomPaint(
            painter: _ConfettiPainter(_particles, _ctrl.value),
            size: Size.infinite,
          );
        },
      ),
    );
  }
}

class _Particle {
  final double vx;
  final double vy;
  final double size;
  final double spin;
  final Color color;
  final bool isCircle;

  _Particle({
    required this.vx,
    required this.vy,
    required this.size,
    required this.spin,
    required this.color,
    required this.isCircle,
  });
}

class _ConfettiPainter extends CustomPainter {
  final List<_Particle> particles;
  final double t;

  _ConfettiPainter(this.particles, this.t);

  @override
  void paint(Canvas canvas, Size size) {
    final origin = Offset(size.width * 0.5, size.height * 0.35);
    final opacity = (1.0 - Curves.easeIn.transform(t)).clamp(0.0, 1.0);
    const gravity = 520.0;

    for (final p in particles) {
      final x = origin.dx + p.vx * t;
      final y = origin.dy + p.vy * t + 0.5 * gravity * t * t;
      final paint = Paint()..color = p.color.withValues(alpha: opacity);

      canvas.save();
      canvas.translate(x, y);
      canvas.rotate(p.spin * t);
      if (p.isCircle) {
        canvas.drawCircle(Offset.zero, p.size * 0.5, paint);
      } else {
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromCenter(center: Offset.zero, width: p.size, height: p.size * 0.55),
            const Radius.circular(2),
          ),
          paint,
        );
      }
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(covariant _ConfettiPainter oldDelegate) => oldDelegate.t != t;
}

/// Micro screen-shake widget for HP damage hits in 1v1 Duels.
class ShakeWidget extends StatefulWidget {
  final int shakeKey;
  final Widget child;

  const ShakeWidget({super.key, required this.shakeKey, required this.child});

  @override
  State<ShakeWidget> createState() => _ShakeWidgetState();
}

class _ShakeWidgetState extends State<ShakeWidget>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 380),
    );
  }

  @override
  void didUpdateWidget(covariant ShakeWidget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.shakeKey != oldWidget.shakeKey && widget.shakeKey > 0) {
      _ctrl.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, child) {
        final dx = _ctrl.isAnimating
            ? sin(_ctrl.value * pi * 6) * 8 * (1 - _ctrl.value)
            : 0.0;
        return Transform.translate(offset: Offset(dx, 0), child: child);
      },
      child: widget.child,
    );
  }
}

/// Floating Bump-style sticker reaction bubble that rises & fades out.
class FloatingEmojiSticker extends StatefulWidget {
  final String emoji;
  final VoidCallback onComplete;

  const FloatingEmojiSticker({
    super.key,
    required this.emoji,
    required this.onComplete,
  });

  @override
  State<FloatingEmojiSticker> createState() => _FloatingEmojiStickerState();
}

class _FloatingEmojiStickerState extends State<FloatingEmojiSticker>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1100),
    )..addStatusListener((s) {
        if (s == AnimationStatus.completed) widget.onComplete();
      });
    _ctrl.forward();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, _) {
        final t = _ctrl.value;
        final dy = -130 * Curves.easeOutCubic.transform(t);
        final scale = t < 0.2 ? 0.5 + (t / 0.2) * 0.7 : 1.2 - (t - 0.2) * 0.25;
        final opacity = (1.0 - Curves.easeIn.transform(t)).clamp(0.0, 1.0);
        return Opacity(
          opacity: opacity,
          child: Transform.translate(
            offset: Offset(sin(t * pi * 2) * 14, dy),
            child: Transform.scale(
              scale: scale,
              child: Text(widget.emoji, style: const TextStyle(fontSize: 38)),
            ),
          ),
        );
      },
    );
  }
}
