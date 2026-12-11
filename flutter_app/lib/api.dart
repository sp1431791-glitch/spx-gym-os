import 'flavor.dart';
// UNTESTED. REST client for the SPX GYM OS server. Keeps the session cookie by hand.
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

const apiBase = String.fromEnvironment('API_BASE'); // no default: set by the gym owner / installer

class ApiError implements Exception {
  final int status; final String message;
  ApiError(this.status, this.message);
  @override String toString() => message;
}

class Api {
  static final Api i = Api._();
  Api._();
  String? _cookie;
  Future<void> load() async { _cookie = (await SharedPreferences.getInstance()).getString('spx_cookie'); }
  bool get hasSession => _cookie != null;
  Future<void> _save(String? c) async {
    _cookie = c; final p = await SharedPreferences.getInstance();
    if (c == null) { await p.remove('spx_cookie'); } else { await p.setString('spx_cookie', c); }
  }
  Uri url(String path) => Uri.parse('$apiBase/api$path');
  Map<String, String> headers({bool json = false}) => {
    'x-requested-with': 'spx',
    'x-spx-app': Flavor.app,
    if (json) 'content-type': 'application/json',
    if (_cookie != null) 'cookie': _cookie!,
  };
  Future<dynamic> _handle(http.Response r) async {
    final sc = r.headers['set-cookie'];
    if (sc != null && sc.startsWith('spx=')) { final v = sc.split(';').first; await _save(v == 'spx=' ? null : v); }
    dynamic body; try { body = jsonDecode(utf8.decode(r.bodyBytes)); } catch (_) { body = null; }
    if (r.statusCode >= 400) {
      throw ApiError(r.statusCode, (body is Map && body['error'] != null) ? body['error'].toString() : 'Something went wrong (${r.statusCode})');
    }
    return body;
  }
  Future<dynamic> get(String path) async {
    if (apiBase.isEmpty) throw ApiError(0, 'Server address is not set (API_BASE).');
    return _handle(await http.get(url(path), headers: headers()));
  }
  Future<dynamic> send(String method, String path, [Map<String, dynamic>? body]) async {
    if (apiBase.isEmpty) throw ApiError(0, 'Server address is not set (API_BASE).');
    final req = http.Request(method, url(path))..headers.addAll(headers(json: true))..body = jsonEncode(body ?? {});
    return _handle(await http.Response.fromStream(await req.send()));
  }
  Future<dynamic> post(String p, [Map<String, dynamic>? b]) => send('POST', p, b);
  Future<dynamic> patch(String p, Map<String, dynamic> b) => send('PATCH', p, b);
  Future<dynamic> put(String p, Map<String, dynamic> b) => send('PUT', p, b);
  Future<void> logout() async { try { await post('/logout'); } catch (_) {} await _save(null); }
  // Download link for reports (the browser/app opens it with the session cookie).
  String reportUrl(String type, String period, String format, {String? from, String? to}) =>
      '$apiBase/api/reports/$type?period=$period&format=$format${period == 'custom' ? '&from=$from&to=$to' : ''}';
  Map<String, String> get downloadHeaders => headers();
}
String rupees(num? paise) => paise == null ? '-' : '\u20B9${(paise / 100).toStringAsFixed(paise % 100 == 0 ? 0 : 2)}';
