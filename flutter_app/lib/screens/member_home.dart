import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../api.dart';
import '../geofence.dart';
import '../i18n.dart';

class MemberHome extends StatefulWidget { final Future<void> Function() onLogout; const MemberHome({super.key, required this.onLogout}); @override State<MemberHome> createState() => _S(); }
class _S extends State<MemberHome> {
  Map<String, dynamic>? d; String err = '', msg = '';
  @override void initState() { super.initState(); load(); }
  Future<void> load() async {
    try { d = Map<String, dynamic>.from(await Api.i.get('/member/home')); setState(() => err = ''); if (d!['consent']?['location'] == true) _startGeo(); }
    catch (x) { setState(() => err = x.toString()); }
  }
  Future<void> _startGeo() async {
    final g = d?['gym']; if (g == null || g['lat'] == null || g['lng'] == null) return; // gym GPS point "to be added by the gym owner"
    final e = await Geofence.start(lat: (g['lat'] as num).toDouble(), lng: (g['lng'] as num).toDouble(), radiusM: ((g['geofence_radius_m'] ?? 100) as num).toDouble());
    if (e != null && mounted) setState(() => msg = e);
  }
  Future<void> consent(bool yes) async {
    try { await Api.i.post('/member/consent', {'kind': 'location', 'granted': yes}); if (!yes) await Geofence.stop(); await load(); } catch (x) { setState(() => err = x.toString()); }
  }
  Future<void> scan() async {
    final token = await Navigator.push<String>(context, MaterialPageRoute(builder: (_) => Scaffold(appBar: AppBar(title: const Text('Scan the gym QR code')), body: MobileScanner(onDetect: (cap) { final v = cap.barcodes.isNotEmpty ? cap.barcodes.first.rawValue : null; if (v != null) Navigator.pop(context, v); }))));
    if (token == null) return;
    try { final r = await Api.i.post('/member/checkin', {'token': token}); setState(() { msg = 'Done: ${r['direction'] ?? 'check-in saved'}'; err = ''; }); load(); } catch (x) { setState(() => err = x.toString()); }
  }
  @override Widget build(BuildContext c) {
    final consentOn = d?['consent']?['location'] == true;
    return Scaffold(appBar: AppBar(title: const Text('SPX GYM OS'), actions: [TextButton(onPressed: Lang.i.toggle, child: Text(Lang.i.code == 'en' ? 'Hinglish' : 'English')), TextButton(onPressed: widget.onLogout, child: Text(t('Log out')))]),
      body: ListView(padding: const EdgeInsets.all(12), children: [
        if (err.isNotEmpty) Text(err, style: const TextStyle(color: Colors.redAccent)), if (msg.isNotEmpty) Text(msg),
        if (d != null) ...[
          Card(child: ListTile(title: Text('${d!['member']?['full_name'] ?? ''}'), subtitle: Text('${d!['membership']?['plan_name'] ?? 'No plan'} until ${d!['membership']?['end_date'] ?? '-'}'))),
          FilledButton.icon(onPressed: scan, icon: const Icon(Icons.qr_code_scanner), label: const Text('Check in with gym QR')),
          const SizedBox(height: 8),
          Card(child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Automatic check-in (optional)', style: TextStyle(fontWeight: FontWeight.bold)),
            const Text('If you allow it, this app notices when you arrive at or leave the gym and saves your visit. It records only arrive and leave times, not where you travel. You can turn it off any time. The QR code always works without it.'),
            Row(children: [if (!consentOn) FilledButton(onPressed: () => consent(true), child: const Text('Allow')), if (consentOn) OutlinedButton(onPressed: () => consent(false), child: const Text('Turn off'))]),
          ]))),
          const Text('Recent visits', style: TextStyle(fontWeight: FontWeight.bold)),
          ...((d!['visits'] as List?) ?? []).map((v) => ListTile(dense: true, title: Text('${v['visit_date']}'.substring(0, 10)), subtitle: Text(v['check_out_at'] == null ? t('Inside now') : '${(v['seconds_inside'] ?? 0) ~/ 60} min'))),
        ],
      ]));
  }
}
