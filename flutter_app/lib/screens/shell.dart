import 'package:flutter/material.dart';
import '../i18n.dart';
import 'dashboard.dart';
import 'members.dart';
import 'payments.dart';
import 'attendance.dart';
import 'more.dart';
import 'member_home.dart';
import 'voice.dart';

class Shell extends StatefulWidget {
  final Map<String, dynamic> me; final Future<void> Function() onLogout;
  const Shell({super.key, required this.me, required this.onLogout});
  @override State<Shell> createState() => _S();
}
class _S extends State<Shell> {
  int tab = 0;
  String get role => (widget.me['user']?['role'] ?? '').toString();
  @override Widget build(BuildContext c) {
    if (role == 'member') return MemberHome(onLogout: widget.onLogout);
    if (role == 'super_admin') return Scaffold(appBar: AppBar(title: const Text('SPX GYM OS Admin')), body: const Center(child: Padding(padding: EdgeInsets.all(24), child: Text('Super Admin uses the web page (PWA). Open the server address in a browser.'))));
    final owner = role == 'owner';
    final pages = <Widget>[const Dashboard(), const MembersScreen(), PaymentsScreen(owner: owner), AttendanceScreen(owner: owner), MoreScreen(owner: owner, me: widget.me, onLogout: widget.onLogout)];
    return ListenableBuilder(listenable: Lang.i, builder: (_, __) => Scaffold(
      appBar: AppBar(title: const Text('SPX GYM OS'), actions: [TextButton(onPressed: Lang.i.toggle, child: Text(Lang.i.code == 'en' ? 'Hinglish' : 'English'))]),
      body: pages[tab],
      floatingActionButton: FloatingActionButton(
        tooltip: 'Voice assistant', onPressed: () => showModalBottomSheet(context: c, isScrollControlled: true, builder: (_) => VoiceSheet(owner: owner)),
        child: const Icon(Icons.mic)),
      bottomNavigationBar: NavigationBar(selectedIndex: tab, onDestinationSelected: (i) => setState(() => tab = i), destinations: [
        NavigationDestination(icon: const Icon(Icons.home_outlined), label: t('Home')),
        NavigationDestination(icon: const Icon(Icons.people_outline), label: t('Members')),
        NavigationDestination(icon: const Icon(Icons.payments_outlined), label: 'Payments'),
        NavigationDestination(icon: const Icon(Icons.how_to_reg_outlined), label: t('Attendance')),
        NavigationDestination(icon: const Icon(Icons.more_horiz), label: t('More')),
      ])));
  }
}
