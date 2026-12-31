import 'package:shared_preferences/shared_preferences.dart';

class ApiConfig {
  ApiConfig._();

  static const String envBaseUrl = String.fromEnvironment(
    'VISORA_API_BASE_URL',
    defaultValue: 'http://localhost:4000',
  );

  static const String _prefsKey = 'visora_api_base_url';
  static const Duration requestTimeout = Duration(seconds: 5);
  static const int maxGetRetries = 2;

  static String _currentBaseUrl = normalizeUrl(envBaseUrl);

  static String get baseUrl => _currentBaseUrl;

  static String normalizeUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return 'http://localhost:4000';
    return trimmed.endsWith('/') ? trimmed.substring(0, trimmed.length - 1) : trimmed;
  }

  static bool isValidBaseUrl(String raw) {
    final uri = Uri.tryParse(raw.trim());
    return uri != null &&
        (uri.scheme == 'http' || uri.scheme == 'https') &&
        uri.host.isNotEmpty;
  }

  static Future<void> loadSavedBaseUrl() async {
    final prefs = await SharedPreferences.getInstance();
    final saved = prefs.getString(_prefsKey);
    if (saved != null && isValidBaseUrl(saved)) {
      _currentBaseUrl = normalizeUrl(saved);
    }
  }

  static Future<void> setBaseUrl(String url) async {
    if (!isValidBaseUrl(url)) {
      throw ArgumentError('Enter a valid http:// or https:// URL');
    }
    _currentBaseUrl = normalizeUrl(url);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefsKey, _currentBaseUrl);
  }

  static Uri endpoint(String path, [Map<String, String>? queryParameters]) {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final uri = Uri.parse('$_currentBaseUrl$normalizedPath');
    if (queryParameters == null || queryParameters.isEmpty) return uri;
    return uri.replace(queryParameters: queryParameters);
  }
}
