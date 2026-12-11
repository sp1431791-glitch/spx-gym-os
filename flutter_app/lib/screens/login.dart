import 'package:flutter/material.dart';
import '../api.dart';
import '../i18n.dart';
import '../flavor.dart';

class LoginScreen extends StatefulWidget {
  final Future<void> Function() onDone;
  const LoginScreen({super.key, required this.onDone});
  @override State<LoginScreen> createState() => _S();
}
class _S extends State<LoginScreen> {
  final e = TextEditingController(), p = TextEditingController(); String err = ''; bool busy = false;
  Future<void> go() async {
    setState(() { busy = true; err = ''; });
    try { await Api.i.post('/login', {'email': e.text.trim(), 'password': p.text, 'app': Flavor.app}); await widget.onDone(); }
    catch (x) { setState(() => err = x.toString()); }
    if (mounted) setState(() => busy = false);
  }
  @override Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(title: Text(Flavor.app == 'member' ? 'SPX GYM Member' : 'SPX GYM Owner'), actions: [TextButton(onPressed: Lang.i.toggle, child: Text(Lang.i.code == 'en' ? 'Hinglish' : 'English'))]),
    body: Padding(padding: const EdgeInsets.all(16), child: ListView(children: [
      TextField(controller: e, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email')),
      TextField(controller: p, obscureText: true, decoration: const InputDecoration(labelText: 'Password')),
      if (err.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(err, style: const TextStyle(color: Colors.redAccent))),
      const SizedBox(height: 12),
      FilledButton(onPressed: busy ? null : go, child: Text(t('Log in'))),
    ])));
}
