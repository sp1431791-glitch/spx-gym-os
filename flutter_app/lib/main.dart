// UNTESTED Flutter source. See ../README_UNTESTED.md
import 'package:flutter/material.dart';
import 'api.dart';
import 'flavor.dart';
import 'i18n.dart';
import 'screens/login.dart';
import 'screens/shell.dart';

Future<void> runSpx(String app) async {
  WidgetsFlutterBinding.ensureInitialized();
  Flavor.app = app;
  await Api.i.load(); await Lang.i.load();
  runApp(const SpxApp());
}

class SpxApp extends StatelessWidget {
  const SpxApp({super.key});
  @override Widget build(BuildContext context) => ListenableBuilder(
    listenable: Lang.i,
    builder: (_, __) => MaterialApp(
      title: Flavor.app == 'member' ? 'SPX GYM Member' : 'SPX GYM Owner',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(brightness: Brightness.dark, useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFFD8DCE2), brightness: Brightness.dark)),
      home: const Boot(),
    ));
}

class Boot extends StatefulWidget { const Boot({super.key}); @override State<Boot> createState() => _BootState(); }
class _BootState extends State<Boot> {
  Map<String, dynamic>? me; bool loading = true;
  @override void initState() { super.initState(); _check(); }
  Future<void> _check() async {
    try { if (Api.i.hasSession) me = Map<String, dynamic>.from(await Api.i.get('/me')); } catch (_) { me = null; }
    if (mounted) setState(() => loading = false);
  }
  @override Widget build(BuildContext c) {
    if (loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (me == null) return LoginScreen(onDone: _check);
    return Shell(me: me!, onLogout: () async { await Api.i.logout(); setState(() => me = null); });
  }
}
