import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../api.dart';
import '../i18n.dart';

class MoreScreen extends StatefulWidget { final bool owner; final Map<String, dynamic> me; final Future<void> Function() onLogout; const MoreScreen({super.key, required this.owner, required this.me, required this.onLogout}); @override State<MoreScreen> createState() => _S(); }
class _S extends State<MoreScreen> {
  String type = 'attendance', period = 'daily'; Map<String, dynamic>? preview; String err = '';
  @override void initState() { super.initState(); load(); }
  List<String> get types => ['attendance', if (widget.owner) 'revenue', 'outstanding', 'new_members', if (widget.owner) 'cancelled', 'retention', 'expiry', if (widget.owner) 'automation'];
  Future<void> load() async {
    try { final r = await Api.i.get('/reports/$type?period=$period'); setState(() { preview = Map<String, dynamic>.from(r); err = ''; }); }
    catch (x) { setState(() => err = x.toString()); }
  }
  // Downloads open in the phone browser. The browser must hold the same login; if not, the server answers 401.
  Future<void> open(String fmt) async => launchUrl(Uri.parse(Api.i.reportUrl(type, period, fmt)), mode: LaunchMode.externalApplication);
  @override Widget build(BuildContext c) {
    final u = widget.me['user'] ?? {};
    return ListView(padding: const EdgeInsets.all(12), children: [
      Card(child: ListTile(title: Text('${u['full_name']}'), subtitle: Text('${u['email']} | ${u['role']}'))),
      const SizedBox(height: 8), Text(t('Reports'), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
      DropdownButton<String>(isExpanded: true, value: type, items: types.map((x) => DropdownMenuItem(value: x, child: Text(x.replaceAll('_', ' ')))).toList(), onChanged: (v) { type = v!; load(); }),
      DropdownButton<String>(isExpanded: true, value: period, items: const [DropdownMenuItem(value: 'daily', child: Text('Daily (today)')), DropdownMenuItem(value: 'weekly', child: Text('Weekly (last 7 days)')), DropdownMenuItem(value: 'monthly', child: Text('Monthly (this month)'))], onChanged: (v) { period = v!; load(); }),
      Row(children: [Expanded(child: FilledButton(onPressed: () => open('csv'), child: const Text('Download CSV'))), const SizedBox(width: 8), Expanded(child: FilledButton(onPressed: () => open('pdf'), child: const Text('Download PDF')))]),
      if (err.isNotEmpty) Text(err, style: const TextStyle(color: Colors.redAccent)),
      if (preview != null) Card(child: Padding(padding: const EdgeInsets.all(8), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(preview!['title'], style: const TextStyle(fontWeight: FontWeight.bold)), Text(preview!['sub'] ?? '', style: const TextStyle(fontSize: 11)),
        if ((preview!['rows'] as List).isEmpty) const Text('No data for this period.'),
        ...(preview!['rows'] as List).take(30).map((r) => Text((r as List).join(' | '), style: const TextStyle(fontSize: 11))),
      ]))),
      const SizedBox(height: 12), OutlinedButton(onPressed: widget.onLogout, child: Text(t('Log out'))),
    ]);
  }
}
