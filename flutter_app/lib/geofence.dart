// UNTESTED. Background geofence check-in. Sends only enter/exit events (no travel path) to /api/member/geo-events.
// Needs: member consent "location" (asked on the member home screen), Android location permission "Allow all the time".
// Simple design: a foreground-service location stream compares distance to the gym circle and reports transitions.
import 'dart:async';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'api.dart';

class Geofence {
  static StreamSubscription<Position>? _sub; static bool _inside = false;
  static Future<String?> start({required double lat, required double lng, required double radiusM}) async {
    var perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) perm = await Geolocator.requestPermission();
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return 'Location permission is off. Use the gym QR code instead.';
    final prefs = await SharedPreferences.getInstance(); _inside = prefs.getBool('geo_inside') ?? false;
    await _sub?.cancel();
    _sub = Geolocator.getPositionStream(locationSettings: AndroidSettings(accuracy: LocationAccuracy.medium, distanceFilter: 25,
      foregroundNotificationConfig: const ForegroundNotificationConfig(notificationTitle: 'SPX GYM OS', notificationText: 'Automatic gym check-in is on', enableWakeLock: false)))
      .listen((p) async {
        final d = Geolocator.distanceBetween(p.latitude, p.longitude, lat, lng);
        final nowInside = d <= radiusM;
        if (nowInside == _inside) return;
        _inside = nowInside; await prefs.setBool('geo_inside', _inside);
        try {
          await Api.i.post('/member/geo-events', {'events': [{
            'kind': nowInside ? 'enter' : 'exit', 'occurred_at': DateTime.now().toUtc().toIso8601String(),
            'lat': p.latitude, 'lng': p.longitude, 'accuracy_m': p.accuracy,
            'device_event_id': '${DateTime.now().microsecondsSinceEpoch}-${nowInside ? 'e' : 'x'}',
          }]});
        } catch (_) { /* offline: this build does not queue events yet (see README) */ }
      });
    return null;
  }
  static Future<void> stop() async { await _sub?.cancel(); _sub = null; }
}
