class AppConfig {
  /// The live server (HTTPS + WSS).
  /// Users can still override this in Settings for local LAN/dev testing.
  static String get defaultServerUrl => 'https://pinperson.com';

  static String normalizeUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return defaultServerUrl;
    var url = trimmed;
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'http://$url';
    }
    while (url.endsWith('/')) {
      url = url.substring(0, url.length - 1);
    }
    return url;
  }

  static String resolvePortraitUrl(String serverUrl, String? portraitPath) {
    if (portraitPath == null || portraitPath.isEmpty) return '';
    if (portraitPath.startsWith('http://') || portraitPath.startsWith('https://')) {
      return portraitPath;
    }
    return '${normalizeUrl(serverUrl)}$portraitPath';
  }
}
