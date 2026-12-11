import 'package:flutter/material.dart';
import '../api.dart';
import '../i18n.dart';

class AttendanceScreen extends StatefulWidget { final bool owner; const AttendanceScreen({super.key, required this.owner}); @override State<AttendanceScreen> createState() => _S(); }
class _S extends State<AttendanceScreen> {
  List rows = []; String err = ''; Map<String, dynamic>? qr;
  @override void initState() { super.initState(); load(); }
  Future<void> load() async {
    try { final r = await Api.i.get('/attendance'); qr = Map<String, dynamic>.from(await Api.i.get('/attendance/qr')); setState(() { rows = r['rows'] as List; err = ''; }); }
    catch (x) { setState(() => err = x.toString()); }
  }
  String hm(String? s) { if (s == null) return ''; final d = DateTime.parse(s).toUtc().add(const Duration(hours: 5, minutes: 30)); return '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}'; }
  Future<void> correct(Map r) async {
    final reason = TextEditingController(); final co = TextEditingController(text: r['check_out_at'] == null ? '' : r['check_out_at']);
    await showDialog(context: context, builder: (ctx) => AlertDialog(title: const Text('Correct this visit'), content: Column(mainAxisSize: MainAxisSize.min, children: [
      const Text('A visit must be at least 5 minutes. Leave check-out empty if the person did not check out: the visit stays open and shows "No check-out".'),
      TextField(controller: co, decoration: const InputDecoration(labelText: 'Check-out (ISO time, empty = none)')),
      TextField(controller: reason, decoration: const InputDecoration(labelText: 'Reason (required)')),
    ]), actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: Text(t('Cancel'))), FilledButton(onPressed: () async {
      try { await Api.i.post('/attendance/${r['id']}/correct', {'check_in_at': r['check_in_at'], 'check_out_at': co.text.trim().isEmpty ? null : co.text.trim(), 'reason': reason.text}); if (ctx.mounted) Navigator.pop(ctx); load(); }
      catch (x) { setState(() => err = x.toString()); if (ctx.mounted) Navigator.pop(ctx); } }, child: const Text('Save correction'))]));
  }
  @override Widget build(BuildContext c) => RefreshIndicator(onRefresh: load, child: ListView(padding: const EdgeInsets.all(12), children: [
    if (err.isNotEmpty) Text(err, style: const TextStyle(color: Colors.redAccent)),
    if (qr != null) Card(child: Padding(padding: const EdgeInsets.all(12), child: Column(children: [
      const Text('Gym QR code (changes every minute). Show the code text to members, or print the PWA QR page.'),
      SelectableText(qr!['token'].toString(), style: const TextStyle(fontSize: 10)),
    ]))),
    if (rows.isEmpty) const Padding(padding: EdgeInsets.all(24), child: Text('No visits today.')),
    ...rows.map((r) {
      final open = r['check_out_at'] == null;
      return Card(child: ListTile(
        title: Text('${r['full_name']} (${r['member_code']})'),
        subtitle: Text('${hm(r['check_in_at'])} to ${open ? (r['open_status'] == 'inside' ? t('Inside now') : t('No check-out')) : hm(r['check_out_at'])}${open && r['open_status'] == 'no_checkout' ? '\nCheck-out was not recorded. Time inside is unknown.' : ''}'),
        trailing: widget.owner ? TextButton(onPressed: () => correct(r), child: const Text('Correct')) : null));
    }),
  ]));
}
