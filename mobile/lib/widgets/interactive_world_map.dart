import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart' as gmaps;
import 'package:latlong2/latlong.dart';
import '../services/local_prefs_service.dart';
import '../theme/app_theme.dart';

const _kLightStyleJson = '''
[
  {"featureType":"poi.business","stylers":[{"visibility":"off"}]},
  {"featureType":"poi.attraction","stylers":[{"visibility":"off"}]},
  {"featureType":"poi.government","stylers":[{"visibility":"off"}]},
  {"featureType":"poi.medical","stylers":[{"visibility":"off"}]},
  {"featureType":"poi.place_of_worship","stylers":[{"visibility":"off"}]},
  {"featureType":"poi.school","stylers":[{"visibility":"off"}]},
  {"featureType":"poi.sports_complex","stylers":[{"visibility":"off"}]},
  {"featureType":"transit","stylers":[{"visibility":"off"}]},
  {"featureType":"administrative.neighborhood","stylers":[{"visibility":"off"}]},
  {"featureType":"water","elementType":"geometry.fill","stylers":[{"color":"#94d0f5"}]},
  {"featureType":"water","elementType":"geometry.stroke","stylers":[{"color":"#7dbde6"}]},
  {"featureType":"water","elementType":"labels.text.fill","stylers":[{"color":"#3b6f97"}]},
  {"featureType":"water","elementType":"labels.text.stroke","stylers":[{"color":"#e9f6ff"},{"weight":2}]},
  {"featureType":"landscape.natural","elementType":"geometry.fill","stylers":[{"saturation":20},{"lightness":4}]},
  {"featureType":"landscape.natural.landcover","elementType":"geometry.fill","stylers":[{"saturation":30},{"lightness":2}]},
  {"featureType":"landscape.man_made","elementType":"geometry.fill","stylers":[{"color":"#f1f3f4"}]},
  {"featureType":"poi.park","elementType":"geometry.fill","stylers":[{"color":"#bfe6c4"}]},
  {"featureType":"road.highway","elementType":"geometry.fill","stylers":[{"color":"#fae08c"}]},
  {"featureType":"road.highway","elementType":"geometry.stroke","stylers":[{"color":"#e0bc56"}]},
  {"featureType":"road.arterial","elementType":"geometry.fill","stylers":[{"color":"#ffffff"}]},
  {"featureType":"road.arterial","elementType":"geometry.stroke","stylers":[{"color":"#d3dde4"}]},
  {"featureType":"road.local","elementType":"geometry.fill","stylers":[{"color":"#ffffff"}]},
  {"featureType":"administrative.country","elementType":"geometry.stroke","stylers":[{"color":"#586c7d"},{"weight":1.25}]},
  {"featureType":"administrative.province","elementType":"geometry.stroke","stylers":[{"color":"#aebdc9"},{"weight":0.7}]},
  {"featureType":"administrative.country","elementType":"labels.text.fill","stylers":[{"color":"#1f2b33"}]},
  {"featureType":"administrative.country","elementType":"labels.text.stroke","stylers":[{"color":"#ffffff"},{"weight":3}]},
  {"featureType":"administrative.province","elementType":"labels.text.fill","stylers":[{"color":"#5f7382"}]},
  {"featureType":"administrative.locality","elementType":"labels.text.fill","stylers":[{"color":"#2b3944"}]},
  {"elementType":"labels.text.stroke","stylers":[{"color":"#ffffff"},{"weight":2.5}]}
]
''';

const _kNoLabelsStyleJson = '''
[
  {"featureType":"poi.business","stylers":[{"visibility":"off"}]},
  {"featureType":"poi.attraction","stylers":[{"visibility":"off"}]},
  {"featureType":"transit","stylers":[{"visibility":"off"}]},
  {"elementType":"labels","stylers":[{"visibility":"off"}]},
  {"featureType":"water","elementType":"geometry.fill","stylers":[{"color":"#94d0f5"}]},
  {"featureType":"landscape.natural","elementType":"geometry.fill","stylers":[{"saturation":20},{"lightness":4}]},
  {"featureType":"landscape.natural.landcover","elementType":"geometry.fill","stylers":[{"saturation":30},{"lightness":2}]},
  {"featureType":"poi.park","elementType":"geometry.fill","stylers":[{"color":"#bfe6c4"}]},
  {"featureType":"road.highway","elementType":"geometry.fill","stylers":[{"color":"#fae08c"}]},
  {"featureType":"administrative.country","elementType":"geometry.stroke","stylers":[{"color":"#586c7d"},{"weight":1.25}]}
]
''';

const _kDarkStyleJson = '''
[
  {"featureType":"poi","stylers":[{"visibility":"off"}]},
  {"featureType":"transit","stylers":[{"visibility":"off"}]},
  {"featureType":"road","stylers":[{"visibility":"off"}]},
  {"elementType":"geometry","stylers":[{"color":"#1b1b3a"}]},
  {"featureType":"water","elementType":"geometry","stylers":[{"color":"#0e1729"}]},
  {"featureType":"administrative.country","elementType":"geometry.stroke","stylers":[{"color":"#46467a"},{"weight":1.1}]},
  {"elementType":"labels.text.fill","stylers":[{"color":"#a8a6e0"}]},
  {"elementType":"labels.text.stroke","stylers":[{"color":"#14142b"},{"weight":2.5}]}
]
''';

class InteractiveWorldMap extends StatefulWidget {
  final LatLng? selectedPin;
  final LatLng? opponentPin;
  final LatLng? answerPin;
  final String? selfLabel;
  final String? opponentLabel;
  final String? answerLabel;
  final MapStyleKind mapStyle;
  final VoidCallback? onCycleMapStyle;
  final bool interactivePinning;
  final ValueChanged<LatLng>? onPinChanged;
  final bool fitToResult;

  /// Start zoomed in on Turkey (province hunt).
  final bool turkey;

  const InteractiveWorldMap({
    super.key,
    this.selectedPin,
    this.opponentPin,
    this.answerPin,
    this.selfLabel,
    this.opponentLabel,
    this.answerLabel,
    this.mapStyle = MapStyleKind.voyager,
    this.onCycleMapStyle,
    this.interactivePinning = true,
    this.onPinChanged,
    this.fitToResult = false,
    this.turkey = false,
  });

  @override
  State<InteractiveWorldMap> createState() => _InteractiveWorldMapState();
}

class _InteractiveWorldMapState extends State<InteractiveWorldMap> {
  gmaps.GoogleMapController? _controller;
  bool _hasFittedCurrentResult = false;

  gmaps.CameraPosition get _home => widget.turkey
      ? const gmaps.CameraPosition(target: gmaps.LatLng(39, 35.3), zoom: 4.6)
      : const gmaps.CameraPosition(target: gmaps.LatLng(28, 12), zoom: 1.8);

  gmaps.LatLng _toG(LatLng p) => gmaps.LatLng(p.latitude, p.longitude);

  String? get _styleJson {
    switch (widget.mapStyle) {
      case MapStyleKind.voyager:
        return _kLightStyleJson;
      case MapStyleKind.dark:
        return _kDarkStyleJson;
      case MapStyleKind.nolabels:
        return _kNoLabelsStyleJson;
      case MapStyleKind.osm:
        return null;
    }
  }

  gmaps.MapType get _mapType => widget.mapStyle == MapStyleKind.osm
      ? gmaps.MapType.hybrid
      : gmaps.MapType.normal;

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant InteractiveWorldMap oldWidget) {
    super.didUpdateWidget(oldWidget);

    // A mixed deck can switch between the world and Turkey from round to round.
    if (widget.answerPin == null && widget.turkey != oldWidget.turkey) {
      _controller?.animateCamera(gmaps.CameraUpdate.newCameraPosition(_home));
    }

    if (widget.answerPin == null && oldWidget.answerPin != null) {
      _hasFittedCurrentResult = false;
      _controller?.animateCamera(
        gmaps.CameraUpdate.newCameraPosition(
          _home,
        ),
      );
    } else if (widget.fitToResult &&
        widget.answerPin != null &&
        !_hasFittedCurrentResult) {
      _hasFittedCurrentResult = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _fitResultBounds());
    }
  }

  void _fitResultBounds() {
    final ctrl = _controller;
    if (!mounted || ctrl == null || widget.answerPin == null) return;

    final pts = <LatLng>[widget.answerPin!];
    if (widget.selectedPin != null) pts.add(widget.selectedPin!);
    if (widget.opponentPin != null) pts.add(widget.opponentPin!);

    if (pts.length == 1) {
      ctrl.animateCamera(
        gmaps.CameraUpdate.newLatLngZoom(_toG(pts.first), 5.0),
      );
      return;
    }

    double minLat = pts.first.latitude, maxLat = pts.first.latitude;
    double minLng = pts.first.longitude, maxLng = pts.first.longitude;
    for (final p in pts) {
      minLat = math.min(minLat, p.latitude);
      maxLat = math.max(maxLat, p.latitude);
      minLng = math.min(minLng, p.longitude);
      maxLng = math.max(maxLng, p.longitude);
    }

    // Guard against identical points
    if ((maxLat - minLat).abs() < 0.05 && (maxLng - minLng).abs() < 0.05) {
      ctrl.animateCamera(
        gmaps.CameraUpdate.newLatLngZoom(_toG(widget.answerPin!), 6.5),
      );
      return;
    }

    final bounds = gmaps.LatLngBounds(
      southwest: gmaps.LatLng(minLat, minLng),
      northeast: gmaps.LatLng(maxLat, maxLng),
    );
    ctrl.animateCamera(gmaps.CameraUpdate.newLatLngBounds(bounds, 64));
  }

  @override
  Widget build(BuildContext context) {
    final polylines = <gmaps.Polyline>{};
    if (widget.answerPin != null) {
      if (widget.selectedPin != null) {
        polylines.add(
          gmaps.Polyline(
            polylineId: const gmaps.PolylineId('self_line'),
            points: [_toG(widget.selectedPin!), _toG(widget.answerPin!)],
            color: AppColors.primary,
            width: 4,
            patterns: [gmaps.PatternItem.dash(14), gmaps.PatternItem.gap(8)],
          ),
        );
      }
      if (widget.opponentPin != null) {
        polylines.add(
          gmaps.Polyline(
            polylineId: const gmaps.PolylineId('foe_line'),
            points: [_toG(widget.opponentPin!), _toG(widget.answerPin!)],
            color: AppColors.opponent,
            width: 4,
            patterns: [gmaps.PatternItem.dash(14), gmaps.PatternItem.gap(8)],
          ),
        );
      }
    }

    final markers = <gmaps.Marker>{};
    if (widget.selectedPin != null) {
      markers.add(
        gmaps.Marker(
          markerId: const gmaps.MarkerId('self'),
          position: _toG(widget.selectedPin!),
          icon: gmaps.BitmapDescriptor.defaultMarkerWithHue(
            gmaps.BitmapDescriptor.hueGreen,
          ),
          infoWindow: gmaps.InfoWindow(title: widget.selfLabel ?? 'SEN'),
        ),
      );
    }
    if (widget.opponentPin != null) {
      markers.add(
        gmaps.Marker(
          markerId: const gmaps.MarkerId('foe'),
          position: _toG(widget.opponentPin!),
          icon: gmaps.BitmapDescriptor.defaultMarkerWithHue(
            gmaps.BitmapDescriptor.hueViolet,
          ),
          infoWindow: gmaps.InfoWindow(
            title: (widget.opponentLabel ?? 'RAKİP').split(' ').first,
          ),
        ),
      );
    }
    if (widget.answerPin != null) {
      markers.add(
        gmaps.Marker(
          markerId: const gmaps.MarkerId('answer'),
          position: _toG(widget.answerPin!),
          icon: gmaps.BitmapDescriptor.defaultMarkerWithHue(
            gmaps.BitmapDescriptor.hueRose,
          ),
          infoWindow: gmaps.InfoWindow(
            title: widget.answerLabel ?? 'DOĞUM YERİ',
          ),
        ),
      );
    }

    return ClipRRect(
      borderRadius: BorderRadius.circular(22),
      child: Stack(
        children: [
          gmaps.GoogleMap(
            initialCameraPosition: _home,
            mapType: _mapType,
            style: _styleJson,
            minMaxZoomPreference: const gmaps.MinMaxZoomPreference(1.2, 13.0),
            zoomControlsEnabled: false,
            mapToolbarEnabled: false,
            myLocationButtonEnabled: false,
            compassEnabled: false,
            rotateGesturesEnabled: false,
            tiltGesturesEnabled: false,
            markers: markers,
            polylines: polylines,
            onMapCreated: (c) {
              _controller = c;
              if (widget.fitToResult && widget.answerPin != null) {
                _fitResultBounds();
              }
            },
            onTap: (pos) {
              if (widget.interactivePinning && widget.onPinChanged != null) {
                HapticFeedback.lightImpact();
                widget.onPinChanged!(LatLng(pos.latitude, pos.longitude));
              }
            },
          ),
          if (widget.onCycleMapStyle != null)
            Positioned(
              right: 10,
              top: 10,
              child: GestureDetector(
                onTap: () {
                  HapticFeedback.selectionClick();
                  widget.onCycleMapStyle?.call();
                },
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: AppColors.bg.withValues(alpha: 0.88),
                    borderRadius: BorderRadius.circular(99),
                    border: Border.all(color: AppColors.border, width: 1.3),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.layers_rounded,
                          size: 14, color: AppColors.gold),
                      const SizedBox(width: 5),
                      Text(
                        widget.mapStyle.labelTr,
                        style: const TextStyle(
                            fontSize: 10.5, fontWeight: FontWeight.w800),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          if (widget.answerPin != null)
            Positioned(
              left: 10,
              top: 10,
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: AppColors.bg.withValues(alpha: 0.88),
                  borderRadius: BorderRadius.circular(99),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _LegendDot(
                        color: AppColors.gold,
                        label: widget.answerLabel ?? 'Doğum'),
                    const SizedBox(width: 8),
                    const _LegendDot(color: AppColors.primary, label: 'Sen'),
                    if (widget.opponentPin != null) ...[
                      const SizedBox(width: 8),
                      const _LegendDot(
                          color: AppColors.opponent, label: 'Rakip'),
                    ],
                  ],
                ),
              ),
            ),
          if (widget.interactivePinning &&
              widget.selectedPin == null &&
              widget.answerPin == null)
            Positioned(
              bottom: 12,
              left: 12,
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                decoration: BoxDecoration(
                  color: AppColors.bg.withValues(alpha: 0.88),
                  borderRadius: BorderRadius.circular(99),
                  border: Border.all(
                      color: AppColors.gold.withValues(alpha: 0.65)),
                ),
                child: const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.touch_app_rounded,
                        size: 15, color: AppColors.gold),
                    SizedBox(width: 6),
                    Text(
                      'Pin bırakmak için dokun',
                      style: TextStyle(
                          fontSize: 11.5, fontWeight: FontWeight.w800),
                    ),
                  ],
                ),
              ),
            ),
          Positioned(
            right: 10,
            bottom: 10,
            child: Column(
              children: [
                _MapZoomBtn(
                  icon: Icons.add_rounded,
                  onTap: () {
                    HapticFeedback.selectionClick();
                    _controller?.animateCamera(gmaps.CameraUpdate.zoomIn());
                  },
                ),
                const SizedBox(height: 6),
                _MapZoomBtn(
                  icon: Icons.remove_rounded,
                  onTap: () {
                    HapticFeedback.selectionClick();
                    _controller?.animateCamera(gmaps.CameraUpdate.zoomOut());
                  },
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _LegendDot extends StatelessWidget {
  final Color color;
  final String label;

  const _LegendDot({required this.color, required this.label});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 8,
          height: 8,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        ),
        const SizedBox(width: 4),
        Text(
          label,
          style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800),
        ),
      ],
    );
  }
}

class _MapZoomBtn extends StatelessWidget {
  final IconData icon;
  final VoidCallback onTap;

  const _MapZoomBtn({required this.icon, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.bg.withValues(alpha: 0.88),
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.border, width: 1.3),
          ),
          child: Icon(icon, size: 19, color: AppColors.textPrimary),
        ),
      ),
    );
  }
}
