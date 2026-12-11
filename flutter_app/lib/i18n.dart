// UNTESTED. English and Roman Hinglish only. No Devanagari on screen, by design.
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

class Lang extends ChangeNotifier {
  static final Lang i = Lang._(); Lang._();
  String code = 'en'; // 'en' or 'hi' (Hinglish)
  Future<void> load() async { code = (await SharedPreferences.getInstance()).getString('lang') ?? 'en'; }
  Future<void> toggle() async { code = code == 'en' ? 'hi' : 'en'; (await SharedPreferences.getInstance()).setString('lang', code); notifyListeners(); }
}
const _hi = {
  'Home': 'Home', 'Members': 'Member', 'Plans': 'Plan', 'Alerts': 'Suchna', 'More': 'Aur',
  'Today': 'Aaj', 'Yesterday': 'Kal', 'This Week': 'Is hafte', 'This Month': 'Is mahine',
  'Total Members': 'Kul member', 'Active': 'Active', 'Inactive': 'Inactive', 'New Members': 'Naye member',
  'Expiring': 'Khatam hone wali', 'Pending Payments': 'Baaki payment', 'Attendance': 'Haziri', 'Revenue': 'Kamai',
  'Monthly fee': 'Mahine ki fee', 'Speak': 'Bolo', 'Save': 'Save karo', 'Cancel': 'Cancel', 'Renew': 'Renew',
  'Record payment': 'Payment likho', 'Reports': 'Reports', 'Log in': 'Log in', 'Log out': 'Log out',
  'Cash': 'Cash', 'UPI': 'UPI', 'Online': 'Online', 'Yes': 'Haan', 'No': 'Nahi',
  'Inside now': 'Abhi andar', 'No check-out': 'Check-out nahi hua',
};
String t(String s) => Lang.i.code == 'hi' ? (_hi[s] ?? s) : s;
