import 'package:flutter/material.dart';
import '../api.dart';
import '../i18n.dart';

class MembersScreen extends StatefulWidget { const MembersScreen({super.key}); @override State<MembersScreen> createState() => _S(); }
class _S extends State<MembersScreen> {
  List list = []; String q = ''; String err = '';
  @override void initState() { super.initState(); load(); }
  Future<void> load() async {
    try { final r = await Api.i.get('/members${q.isEmpty ? '' : '?q=${Uri.encodeQueryComponent(q)}'}'); setState(() { list = r as List; err = ''; }); }
    catch (x) { setState(() => err = x.toString()); }
  }
  @override Widget build(BuildContext c) => Scaffold(
    body: Column(children: [
      Padding(padding: const EdgeInsets.all(8), child: TextField(decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Name, number or code'), onChanged: (v) { q = v; load(); })),
      if (err.isNotEmpty) Text(err, style: const TextStyle(color: Colors.redAccent)),
      Expanded(child: RefreshIndicator(onRefresh: load, child: ListView(children: list.map((m) => ListTile(
        title: Text(m['full_name'] ?? ''), subtitle: Text('${m['member_code']} | ${m['plan_name'] ?? 'No plan'} | ${m['status']}'),
        onTap: () async { await Navigator.push(c, MaterialPageRoute(builder: (_) => MemberDetail(id: m['id']))); load(); })).toList()))),
    ]),
    floatingActionButtonLocation: FloatingActionButtonLocation.startFloat,
    floatingActionButton: FloatingActionButton.extended(heroTag: 'add', icon: const Icon(Icons.add), label: const Text('Add member'),
      onPressed: () async { await Navigator.push(c, MaterialPageRoute(builder: (_) => const MemberForm())); load(); }),
  );
}

class MemberDetail extends StatefulWidget { final String id; const MemberDetail({super.key, required this.id}); @override State<MemberDetail> createState() => _D(); }
class _D extends State<MemberDetail> {
  Map<String, dynamic>? m; List payments = []; List plans = []; String err = '';
  @override void initState() { super.initState(); load(); }
  Future<void> load() async {
    try {
      final r = await Api.i.get('/members/${widget.id}'); plans = await Api.i.get('/plans') as List;
      setState(() { m = Map<String, dynamic>.from(r['member']); payments = r['payments'] as List; err = ''; });
    } catch (x) { setState(() => err = x.toString()); }
  }
  Future<void> act(String path, [Map<String, dynamic>? b]) async {
    try { await Api.i.post(path, b); await load(); } catch (x) { setState(() => err = x.toString()); }
  }
  Future<void> renew() async {
    String? planId = plans.isNotEmpty ? plans.first['id'] : null; String pay = 'pending';
    await showDialog(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, set) {
      final p = plans.firstWhere((x) => x['id'] == planId, orElse: () => null);
      final cf = m?['custom_monthly_fee_paise'] as int?;
      final months = p == null ? 1 : (p['duration_days'] / 30).round().clamp(1, 1000);
      final amt = p == null ? null : (cf != null ? cf * months : p['price_paise']);
      return AlertDialog(title: Text(t('Renew')), content: Column(mainAxisSize: MainAxisSize.min, children: [
        DropdownButton<String>(isExpanded: true, value: planId, items: plans.map<DropdownMenuItem<String>>((x) => DropdownMenuItem(value: x['id'], child: Text('${x['name']} - ${rupees(x['price_paise'])}'))).toList(), onChanged: (v) => set(() => planId = v)),
        Text('Fee: ${rupees(amt)} ${cf != null ? '(custom monthly fee)' : '(plan price)'}'),
        DropdownButton<String>(isExpanded: true, value: pay, items: const [DropdownMenuItem(value: 'pending', child: Text('Pending')), DropdownMenuItem(value: 'paid', child: Text('Paid (cash)'))], onChanged: (v) => set(() => pay = v!)),
      ]), actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: Text(t('Cancel'))), FilledButton(onPressed: () { Navigator.pop(ctx); act('/members/${widget.id}/renew', {'plan_id': planId, 'payment_status': pay}); }, child: Text(t('Renew')))]);
    }));
  }
  @override Widget build(BuildContext c) {
    final x = m;
    return Scaffold(appBar: AppBar(title: Text(x?['full_name'] ?? 'Member')), body: x == null ? Center(child: err.isEmpty ? const CircularProgressIndicator() : Text(err)) : ListView(padding: const EdgeInsets.all(12), children: [
      Text('${x['member_code']} | ${x['status']}'),
      Wrap(spacing: 8, children: [
        FilledButton(onPressed: renew, child: Text(t('Renew'))),
        if (x['status'] == 'active') OutlinedButton(onPressed: () => act('/members/${widget.id}/pause', {'confirm': true}), child: const Text('Pause')),
        if (x['status'] == 'paused') OutlinedButton(onPressed: () => act('/members/${widget.id}/resume', {}), child: const Text('Resume')),
        OutlinedButton(onPressed: () async { await Navigator.push(c, MaterialPageRoute(builder: (_) => MemberForm(id: widget.id))); load(); }, child: const Text('Edit')),
      ]),
      if (err.isNotEmpty) Text(err, style: const TextStyle(color: Colors.redAccent)),
      const SizedBox(height: 8), const Text('Personal Details', style: TextStyle(fontWeight: FontWeight.bold)),
      ListTile(dense: true, title: const Text('WhatsApp'), trailing: Text('${x['whatsapp_number']}')),
      ListTile(dense: true, title: Text(t('Monthly fee')), trailing: Text(x['effective_monthly_fee_paise'] == null ? '-' : '${rupees(x['effective_monthly_fee_paise'])} ${x['custom_monthly_fee_paise'] != null ? '(custom)' : '(plan price)'}')),
      ListTile(dense: true, title: const Text('Plan'), trailing: Text('${x['plan_name'] ?? '-'} until ${(x['end_date'] ?? '-').toString().substring(0, (x['end_date'] ?? '-').toString().length >= 10 ? 10 : 1)}')),
      const SizedBox(height: 8), const Text('Payments', style: TextStyle(fontWeight: FontWeight.bold)),
      ...payments.map((p) => ListTile(dense: true, title: Text(rupees(p['amount_paise'])), subtitle: Text('${p['method']} | ${p['status']}'))),
    ]));
  }
}

class MemberForm extends StatefulWidget { final String? id; const MemberForm({super.key, this.id}); @override State<MemberForm> createState() => _F(); }
class _F extends State<MemberForm> {
  final n = TextEditingController(), w = TextEditingController(), fee = TextEditingController(), notes = TextEditingController();
  List plans = []; String? planId; String err = ''; bool owner = false, busy = false;
  @override void initState() { super.initState(); init(); }
  Future<void> init() async {
    try {
      final me = await Api.i.get('/me'); owner = me['user']['role'] == 'owner';
      plans = await Api.i.get('/plans') as List; planId = plans.isNotEmpty ? plans.first['id'] : null;
      if (widget.id != null) {
        final m = (await Api.i.get('/members/${widget.id}'))['member'];
        n.text = m['full_name'] ?? ''; w.text = m['whatsapp_number'] ?? ''; notes.text = m['notes'] ?? '';
        if (m['custom_monthly_fee_paise'] != null) fee.text = (m['custom_monthly_fee_paise'] / 100).toString();
      }
      setState(() {});
    } catch (x) { setState(() => err = x.toString()); }
  }
  Future<void> save() async {
    setState(() { busy = true; err = ''; });
    try {
      final b = <String, dynamic>{'full_name': n.text, 'whatsapp_number': w.text, 'notes': notes.text};
      // Only the owner may send the fee. Empty = clear it (use the plan price). The server also enforces this.
      if (owner) b['custom_monthly_fee'] = fee.text.trim().isEmpty ? null : fee.text.trim();
      if (widget.id != null) { await Api.i.patch('/members/${widget.id}', b); }
      else { b['plan_id'] = planId; b['payment_status'] = 'pending'; await Api.i.post('/members', b); }
      if (mounted) Navigator.pop(context);
    } catch (x) { setState(() => err = x.toString()); }
    if (mounted) setState(() => busy = false);
  }
  @override Widget build(BuildContext c) => Scaffold(appBar: AppBar(title: Text(widget.id == null ? 'Add member' : 'Edit member')), body: ListView(padding: const EdgeInsets.all(12), children: [
    TextField(controller: n, decoration: const InputDecoration(labelText: 'Full name *')),
    TextField(controller: w, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'WhatsApp number *', hintText: '10 digits or +91...')),
    if (widget.id == null) DropdownButton<String>(isExpanded: true, value: planId, items: plans.map<DropdownMenuItem<String>>((x) => DropdownMenuItem(value: x['id'], child: Text('${x['name']} - ${rupees(x['price_paise'])}'))).toList(), onChanged: (v) => setState(() => planId = v)),
    if (owner) TextField(controller: fee, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: InputDecoration(labelText: '${t('Monthly fee')} (INR, optional)', helperText: 'Only the owner can set this. Empty = plan price. Past payments do not change.')),
    TextField(controller: notes, decoration: const InputDecoration(labelText: 'Notes')),
    if (err.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(err, style: const TextStyle(color: Colors.redAccent))),
    const SizedBox(height: 12), FilledButton(onPressed: busy ? null : save, child: Text(t('Save'))),
  ]));
}
