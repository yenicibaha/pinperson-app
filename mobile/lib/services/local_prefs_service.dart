import 'dart:math';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../config/app_config.dart';
import '../widgets/festive.dart';

enum MapStyleKind {
  voyager('voyager', 'Standart'),
  dark('dark', 'Koyu'),
  osm('osm', 'Uydu'),
  nolabels('nolabels', 'Etiketsiz (Zor)');

  final String id;
  final String labelTr;
  const MapStyleKind(this.id, this.labelTr);

  static MapStyleKind fromId(String? id) {
    for (final v in MapStyleKind.values) {
      if (v.id == id) return v;
    }
    return MapStyleKind.voyager;
  }
}

class LocalPrefsService extends ChangeNotifier {
  static const _kPlayerId = 'player_id';
  static const _kPlayerToken = 'player_token';
  static const _kBestPrefix = 'best_';
  static const _kNickname = 'nickname';
  static const _kServerUrl = 'server_url';
  static const _kMapStyle = 'map_style';
  static const _kDailyStreak = 'daily_streak';
  static const _kLastDailyDate = 'last_daily_date';
  static const _kDiscoveredCountries = 'discovered_countries';

  late final SharedPreferences _prefs;

  String _playerId = '';
  String _playerToken = '';
  String _nickname = 'Oyuncu';
  String _serverUrl = AppConfig.defaultServerUrl;
  MapStyleKind _mapStyle = MapStyleKind.voyager;
  int _dailyStreak = 0;
  String? _lastDailyDate;
  Set<String> _discoveredCountries = {};

  String get playerId => _playerId;

  /// Signature issued by the server for [playerId]; empty until first contact.
  String get playerToken => _playerToken;
  String get nickname => _nickname;
  String get serverUrl => _serverUrl;
  MapStyleKind get mapStyle => _mapStyle;
  bool get showMapLabels => _mapStyle != MapStyleKind.nolabels;
  int get dailyStreak => _dailyStreak;
  String? get lastDailyDate => _lastDailyDate;
  Set<String> get discoveredCountries => Set.unmodifiable(_discoveredCountries);

  Future<void> init() async {
    _prefs = await SharedPreferences.getInstance();

    final savedId = _prefs.getString(_kPlayerId);
    if (savedId != null && savedId.isNotEmpty) {
      _playerId = savedId;
    } else {
      final rnd = Random.secure();
      final randHex =
          List.generate(12, (_) => rnd.nextInt(16).toRadixString(16)).join();
      _playerId = 'p-$randHex';
      await _prefs.setString(_kPlayerId, _playerId);
    }

    _playerToken = _prefs.getString(_kPlayerToken) ?? '';
    _nickname = _prefs.getString(_kNickname) ?? 'Oyuncu';
    final savedUrl = _prefs.getString(_kServerUrl);
    _serverUrl = (savedUrl != null && savedUrl.isNotEmpty)
        ? AppConfig.normalizeUrl(savedUrl)
        : AppConfig.defaultServerUrl;
    _mapStyle = MapStyleKind.fromId(_prefs.getString(_kMapStyle));
    _dailyStreak = _prefs.getInt(_kDailyStreak) ?? 0;
    _lastDailyDate = _prefs.getString(_kLastDailyDate);
    _discoveredCountries =
        (_prefs.getStringList(_kDiscoveredCountries) ?? const []).toSet();
  }

  Future<void> setIdentity(String id, String token) async {
    _playerId = id;
    _playerToken = token;
    await _prefs.setString(_kPlayerId, id);
    await _prefs.setString(_kPlayerToken, token);
    notifyListeners();
  }

  /// Forces a new identity on the next request (the server rejected this one).
  Future<void> clearToken() async {
    _playerToken = '';
    await _prefs.remove(_kPlayerToken);
  }

  /// New Year look: on in season unless switched off.
  bool get festive => newYearSeason() && (_prefs.getBool('festive') ?? true);

  Future<void> setFestive(bool on) async {
    await _prefs.setBool('festive', on);
    notifyListeners();
  }

  int bestOf(String mode) => _prefs.getInt('$_kBestPrefix$mode') ?? 0;

  /// Returns true when [score] is a new personal record.
  Future<bool> saveBest(String mode, int score) async {
    if (score <= bestOf(mode)) return false;
    await _prefs.setInt('$_kBestPrefix$mode', score);
    notifyListeners();
    return true;
  }

  Future<void> eraseAll() async {
    await _prefs.clear();
    _playerToken = '';
    _nickname = 'Oyuncu';
    _dailyStreak = 0;
    _lastDailyDate = null;
    _discoveredCountries = {};
    _serverUrl = AppConfig.defaultServerUrl;
    notifyListeners();
  }

  Future<void> setNickname(String value) async {
    final cleaned = value.trim();
    _nickname =
        cleaned.isEmpty ? 'Oyuncu' : cleaned.substring(0, min(cleaned.length, 24));
    await _prefs.setString(_kNickname, _nickname);
    notifyListeners();
  }

  Future<void> setServerUrl(String value) async {
    final next = AppConfig.normalizeUrl(value);
    // Another server signs with another key.
    if (next != _serverUrl) await clearToken();
    _serverUrl = next;
    await _prefs.setString(_kServerUrl, _serverUrl);
    notifyListeners();
  }

  Future<void> resetServerUrl() async {
    _serverUrl = AppConfig.defaultServerUrl;
    await _prefs.remove(_kServerUrl);
    notifyListeners();
  }

  Future<void> setMapStyle(MapStyleKind style) async {
    _mapStyle = style;
    await _prefs.setString(_kMapStyle, style.id);
    notifyListeners();
  }

  Future<void> cycleMapStyle() async {
    final nextIdx = (_mapStyle.index + 1) % MapStyleKind.values.length;
    await setMapStyle(MapStyleKind.values[nextIdx]);
  }

  /// Records a discovered country (Bump Scratch-Map style progress).
  /// Returns true if this country was newly discovered!
  Future<bool> recordDiscoveredCountry(String countryCode) async {
    final code = countryCode.trim().toUpperCase();
    if (code.isEmpty || _discoveredCountries.contains(code)) return false;
    _discoveredCountries = {..._discoveredCountries, code};
    await _prefs.setStringList(
      _kDiscoveredCountries,
      _discoveredCountries.toList(),
    );
    notifyListeners();
    return true;
  }

  Future<void> markDailyCompleted(String dateKey) async {
    if (_lastDailyDate == dateKey) return;
    if (_lastDailyDate != null) {
      try {
        final prev = DateTime.parse('${_lastDailyDate!}T00:00:00Z');
        final curr = DateTime.parse('${dateKey}T00:00:00Z');
        final diff = curr.difference(prev).inDays;
        _dailyStreak = diff == 1 ? _dailyStreak + 1 : 1;
      } catch (_) {
        _dailyStreak = 1;
      }
    } else {
      _dailyStreak = 1;
    }
    _lastDailyDate = dateKey;
    await _prefs.setInt(_kDailyStreak, _dailyStreak);
    await _prefs.setString(_kLastDailyDate, dateKey);
    notifyListeners();
  }
}
