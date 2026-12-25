import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../theme/app_theme.dart';

/// Tactile 3D chunky spring button inspired by Bump/Zenly micro-interactions.
class BumpButton extends StatefulWidget {
  final VoidCallback? onPressed;
  final Widget child;
  final Color color;
  final Color shadowColor;
  final Color textColor;
  final double borderRadius;
  final EdgeInsetsGeometry padding;
  final double depth;

  const BumpButton({
    super.key,
    required this.onPressed,
    required this.child,
    this.color = AppColors.primary,
    this.shadowColor = AppColors.primaryDark,
    this.textColor = const Color(0xFF041A0E),
    this.borderRadius = 18,
    this.padding = const EdgeInsets.symmetric(horizontal: 20, vertical: 15),
    this.depth = 5,
  });

  @override
  State<BumpButton> createState() => _BumpButtonState();
}

class _BumpButtonState extends State<BumpButton> {
  bool _pressed = false;

  bool get _enabled => widget.onPressed != null;

  @override
  Widget build(BuildContext context) {
    final bg = _enabled ? widget.color : AppColors.surfaceLight;
    final lip = _enabled ? widget.shadowColor : AppColors.border;
    final fg = _enabled ? widget.textColor : AppColors.textMuted;
    final offset = _pressed && _enabled ? widget.depth : 0.0;

    return GestureDetector(
      onTapDown: _enabled
          ? (_) {
              HapticFeedback.selectionClick();
              setState(() => _pressed = true);
            }
          : null,
      onTapUp: _enabled
          ? (_) {
              setState(() => _pressed = false);
              HapticFeedback.mediumImpact();
              widget.onPressed?.call();
            }
          : null,
      onTapCancel: () => setState(() => _pressed = false),
      child: AnimatedScale(
        scale: _pressed && _enabled ? 0.96 : 1.0,
        duration: const Duration(milliseconds: 90),
        curve: Curves.easeOutBack,
        child: SizedBox(
          width: double.infinity,
          child: Stack(
            children: [
              // Bottom 3D lip
              Positioned.fill(
                top: widget.depth,
                child: Container(
                  decoration: BoxDecoration(
                    color: lip,
                    borderRadius: BorderRadius.circular(widget.borderRadius),
                  ),
                ),
              ),
              // Main tactile surface
              AnimatedContainer(
                duration: const Duration(milliseconds: 80),
                curve: Curves.easeOut,
                margin: EdgeInsets.only(top: offset, bottom: widget.depth - offset),
                padding: widget.padding,
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: BorderRadius.circular(widget.borderRadius),
                  border: Border.all(
                    color: _enabled
                        ? Colors.white.withValues(alpha: 0.22)
                        : AppColors.border,
                    width: 1.2,
                  ),
                ),
                child: DefaultTextStyle(
                  style: TextStyle(
                    fontSize: 15.5,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 0.3,
                    color: fg,
                  ),
                  child: IconTheme(
                    data: IconThemeData(color: fg, size: 20),
                    // Long labels and large system fonts shrink instead of overflowing.
                    child: Center(
                        child: FittedBox(
                            fit: BoxFit.scaleDown, child: widget.child)),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Squishy tactile wrapper for Bump-style cards and chips.
class BumpTapScale extends StatefulWidget {
  final Widget child;
  final VoidCallback? onTap;
  final double pressedScale;

  const BumpTapScale({
    super.key,
    required this.child,
    this.onTap,
    this.pressedScale = 0.96,
  });

  @override
  State<BumpTapScale> createState() => _BumpTapScaleState();
}

class _BumpTapScaleState extends State<BumpTapScale> {
  bool _down = false;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTapDown: widget.onTap != null
          ? (_) {
              HapticFeedback.selectionClick();
              setState(() => _down = true);
            }
          : null,
      onTapUp: widget.onTap != null
          ? (_) {
              setState(() => _down = false);
              widget.onTap?.call();
            }
          : null,
      onTapCancel: () => setState(() => _down = false),
      child: AnimatedScale(
        scale: _down ? widget.pressedScale : 1.0,
        duration: const Duration(milliseconds: 110),
        curve: Curves.easeOutBack,
        child: widget.child,
      ),
    );
  }
}
