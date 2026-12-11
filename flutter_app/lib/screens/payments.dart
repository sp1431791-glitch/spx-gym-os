import 'package:flutter/material.dart';
import '../api.dart';
import '../i18n.dart';

class PaymentsScreen extends StatefulWidget { final bool owner; const PaymentsScreen({super.key, required this.owner}); @override State<PaymentsScreen> createState() => _S(); }
class _S extends State<PaymentsScreen> {
  List list = []; Map<String, dynamic>? rev; String err = '';
  @override void initState() { super.initState(); load(); }
  Future<void> load() async {
    try {
      list = await Api.i.get('/payments') as List;
      if (widget.owner) rev = Map<String, dynamic>.from(await Api.i.get('/revenue?range=month'));
      setState(() => err = '');
    } catch (x) { setState(() => err = x.toString()); }
  }
  Future<void> record() async {
    final members = await Api.i.get('/members') as List; String? mid = members.isNotEmpty ? members.first['id'] : null; String method = 'cash';
    final amt = TextEditingController();
    void fill(StateSetter set) { final m = members.firstWhere((x) => x['id'] == mid, orElse: () => null); if (m == null) return; final p = (m['pending_paise'] ?? 0) as int; final e = m['effective_monthly_fee_paise']; final v = p > 0 ? p : e; if (v != null) amt.text = (v / 100).toString(); }
    if (!mounted) return;
    await showDialog(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, set) { if (amt.text.isEmpty) fill(set); return AlertDialog(title: Text(t('Record payment')), content: Column(mainAxisSize: MainAxisSize.min, children: [
      DropdownButton<String>(isExpanded: true, value: mid, items: members.map<DropdownMenuItem<String>>((x) => DropdownMenuItem(value: x['id'], child: Text('${x['full_name']} (${x['member_code']})'))).toList(), onChanged: (v) { mid = v; amt.clear(); fill(set); set(() {}); }),
      TextField(controller: amt, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Amount (INR)', helperText: 'Filled from pending amount or monthly fee. You can change it.')),
      DropdownButton<String>(isExpanded: true, value: method, items: const [DropdownMenuItem(value: 'cash', child: Text('Cash')), DropdownMenuItem(value: 'upi_manual', child: Text('UPI (shown on your phone)')), DropdownMenuItem(value: 'other', child: Text('Other'))], onChanged: (v) => set(() => method = v!)),
    ]), actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: Text(t('Cancel'))), FilledButton(onPressed: () async { try { await Api.i.post('/payments/manual', {'member_id': mid, 'amount_rupees': amt.text, 'method': method}); if (ctx.mounted) Navigator.pop(ctx); load(); } catch (x) { setState(() => err = x.toString()); if (ctx.mounted) Navigator.pop(ctx); } }, child: const Text('OK'))]); }));
  }
  Widget line(String a, num? p) => Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text(a), Text(rupees(p), style: const TextStyle(fontWeight: FontWeight.bold))]));
  @override Widget build(BuildContext c) => Scaffold(
    body: RefreshIndicator(onRefresh: load, child: ListView(padding: const EdgeInsets.all(12), children: [
      if (err.isNotEmpty) Text(err, style: const TextStyle(color: Colors.redAccent)),
      if (rev != null) Card(child: Padding(padding: const EdgeInsets.all(12), child: Column(children: [
        line('Collected this month', rev!['collected']), line('Pending', rev!['pending']), const Divider(),
        const Align(alignment: Alignment.centerLeft, child: Text('Collected by method (this month)')),
        line(t('Cash'), rev!['cash']), line(t('UPI'), rev!['upi']), line(t('Online'), rev!['online']), const Divider(), line('Refunded', rev!['refunded']),
      ]))),
      ...list.map((p) => ListTile(title: Text('${rupees(p['amount_paise'])} | ${p['status']}'), subtitle: Text('${p['full_name'] ?? ''} ${p['method']} ${p['receipt_no'] ?? ''}'))),
    ])),
    floatingActionButtonLocation: FloatingActionButtonLocation.startFloat,
    floatingActionButton: FloatingActionButton.extended(heroTag: 'rec', onPressed: record, icon: const Icon(Icons.add), label: Text(t('Record payment'))));
}
