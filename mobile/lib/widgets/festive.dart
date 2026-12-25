import 'dart:math';
import 'package:flutter/material.dart';

/// The New Year look runs from 1 December to 10 January.
bool newYearSeason([DateTime? now]) {
  final d = now ?? DateTime.now();
  return d.month == 12 || (d.month == 1 && d.day <= 10);
}

String newYearLabel([DateTime? now]) {
  final d = now ?? DateTime.now();
  if (d.month != 12) return 'Mutlu yıllar ${d.year}!';
  final left = 31 - d.day;
  return left == 0 ? 'Bu gece yeni yıl!' : 'Yeni yıla $left gün';
}

/// Falling snow and a string of lights. Never takes touches.
class SnowOverlay extends StatefulWidget {
  const SnowOverlay({super.key});

  @override
  State<SnowOverlay> createState() => _SnowOverlayState();
}

class _SnowOverlayState extends State<SnowOverlay>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c =
      AnimationController(vsync: this, duration: const Duration(seconds: 24));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    MediaQuery.disableAnimationsOf(context) ? _c.stop() : _c.repeat();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => IgnorePointer(
        child: RepaintBoundary(
          child: CustomPaint(
            size: Size.infinite,
            painter: _SnowPainter(_c, MediaQuery.paddingOf(context).top),
          ),
        ),
      );
}

class _SnowPainter extends CustomPainter {
  final Animation<double> t;
  final double top;
  _SnowPainter(this.t, this.top) : super(repaint: t);

  static const _bulbs = [
    Color(0xFFEC4F55), Color(0xFFF2B84B), Color(0xFF6CB928), Color(0xFF5AB4F0),
  ];

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()..color = Colors.white.withValues(alpha: 0.5);
    for (var i = 0; i < 34; i++) {
      // Whole laps per cycle, so the loop has no jump.
      final y = (t.value * (1 + i % 3) + i * 0.137) % 1.0;
      final sway = sin((y * 3 + i) * 2 * pi / 3) * 12;
      canvas.drawCircle(
          Offset((i * 0.373 % 1.0) * size.width + sway, y * (size.height + 20) - 10),
          1.4 + i % 4 * 0.8, p);
    }
    for (var i = 0; i < 14; i++) {
      final glow = 0.55 + 0.45 * sin(t.value * 2 * pi * 12 + i * 1.6);
      canvas.drawCircle(Offset((i + 0.5) / 14 * size.width, top + 3), 3.4,
          Paint()..color = _bulbs[i % 4].withValues(alpha: glow.clamp(0.2, 1)));
    }
  }

  @override
  bool shouldRepaint(covariant _SnowPainter old) => old.top != top;
}
