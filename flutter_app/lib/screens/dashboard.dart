import 'package:flutter/material.dart';
import '../api.dart';
import '../i18n.dart';

class Dashboard extends StatefulWidget { const Dashboard({super.key}); @override State<Dashboard> createState() => _S(); }
class _S extends State<Dashboard> {
  String range = 'month'; Map<String, dynamic>? d; String err = '';
  @override void initState() { super.initState(); load(); }
  Future<void> load() async {
    try { final r = await Api.i.get('/dashboard?range=$range'); setState(() { d = Map<String, dynamic>.from(r); err = ''; }); }
    catch (x) { setState(() => err = x.toString()); }
  }
  Widget tile(String l, Object? n) => Card(child: Padding(padding: const EdgeInsets.all(12), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    Text('$n', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800)), Text(l, style: const TextStyle(fontSize: 12))])));
  @override Widget build(BuildContext c) {
    final chips = {'today': 'Today', 'yesterday': 'Yesterday', 'week': 'This Week', 'month': 'This Month'};
    return RefreshIndicator(onRefresh: load, child: ListView(padding: const EdgeInsets.all(12), children: [
      Wrap(spacing: 8, children: chips.entries.map((e) => ChoiceChip(label: Text(t(e.value)), selected: range == e.key, onSelected: (_) { range = e.key; load(); })).toList()),
      if (err.isNotEmpty) Text(err, style: const TextStyle(color: Colors.redAccent)),
      if (d != null) ...[
        Text('${d!['range']['from']} to ${d!['range']['to']}'),
        GridView.count(crossAxisCount: 2, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(), childAspectRatio: 1.8, children: [
          tile(t('Total Members'), d!['total_members']), tile(t('Active'), d!['active_members']), tile(t('Inactive'), d!['inactive_members']),
          tile(t('New Members'), d!['new_members']), tile(t('Expiring'), d!['expiring_memberships']), tile(t('Pending Payments'), d!['pending_payments']),
          tile('${t('Attendance')} (${t(chips[range]!)})', d!['attendance']?['visits'] ?? '-'),
          tile('${t('Revenue')} (${t(chips[range]!)})', d!['revenue'] == null ? '-' : rupees(d!['revenue'])),
        ]),
        const Text('Expiring means ends within 7 days.', style: TextStyle(fontSize: 12)),
      ],
    ]));
  }
}
