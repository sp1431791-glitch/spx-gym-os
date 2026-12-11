import 'package:flutter/material.dart';
import 'package:speech_to_text/speech_to_text.dart';
import 'package:flutter_tts/flutter_tts.dart';
import '../api.dart';
import '../i18n.dart';

// Voice assistant. Questions run directly. Anything that changes data (pause, fee change) asks Yes / No first.
// Speech output: Hindi, female voice if the phone has one. Text on screen is English or Roman Hinglish only.
class VoiceSheet extends StatefulWidget { final bool owner; const VoiceSheet({super.key, required this.owner}); @override State<VoiceSheet> createState() => _S(); }
class _S extends State<VoiceSheet> {
  final stt = SpeechToText(); final tts = FlutterTts(); final input = TextEditingController();
  String answer = '', err = ''; Map<String, dynamic>? pending; List choices = []; bool hindi = true, listening = false;
  Future<void> speak(String s) async {
    await tts.setLanguage(hindi ? 'hi-IN' : 'en-IN'); await tts.setPitch(1.1);
    try { final voices = await tts.getVoices as List; final f = voices.cast<Map>().where((v) => (v['locale'] ?? '').toString().startsWith(hindi ? 'hi' : 'en') && '${v['name']}'.toLowerCase().contains('female')).toList(); if (f.isNotEmpty) await tts.setVoice({'name': f.first['name'], 'locale': f.first['locale']}); } catch (_) {}
    await tts.speak(s);
  }
  Future<void> run(String text, {String? memberId}) async {
    try {
      final r = Map<String, dynamic>.from(await Api.i.post('/voice/command', {'text': text, 'lang': hindi ? 'hi' : 'en', if (memberId != null) 'member_id': memberId}));
      setState(() { answer = r['answer'] ?? ''; pending = r['needs_confirmation'] == true ? r : null; choices = (r['choices'] as List?) ?? []; err = ''; });
      speak((r['speak'] ?? r['answer'] ?? '').toString());
    } catch (x) { setState(() => err = x.toString()); }
  }
  Future<void> listen() async {
    if (!await stt.initialize()) { setState(() => err = 'This phone cannot listen. Type the command.'); return; }
    setState(() => listening = true);
    await stt.listen(localeId: hindi ? 'hi_IN' : 'en_IN', onResult: (r) { input.text = r.recognizedWords; if (r.finalResult) { setState(() => listening = false); run(r.recognizedWords); } });
  }
  Future<void> confirm(bool yes) async {
    final p = pending; if (p == null) return;
    try { if (yes) { final r = await Api.i.post('/voice/confirm', {'token': p['token'], 'confirm': true}); setState(() { answer = 'Done: ${r['name']}'; }); } else { await Api.i.post('/voice/cancel', {'token': p['token']}); setState(() => answer = 'Cancelled.'); }
    } catch (x) { setState(() => err = x.toString()); }
    setState(() => pending = null);
  }
  @override Widget build(BuildContext c) => Padding(padding: EdgeInsets.only(left: 16, right: 16, top: 16, bottom: MediaQuery.of(c).viewInsets.bottom + 16), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
    const Text('Voice assistant', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
    const Text('Questions run directly. Anything that changes data asks you to confirm.'),
    SwitchListTile(title: Text(hindi ? 'Hinglish (Hindi voice)' : 'English'), value: hindi, onChanged: (v) => setState(() => hindi = v)),
    Row(children: [Expanded(child: TextField(controller: input, decoration: const InputDecoration(hintText: 'aaj kitne member aaye?'), onSubmitted: run)), IconButton(onPressed: () => run(input.text), icon: const Icon(Icons.send))]),
    OutlinedButton.icon(onPressed: listening ? null : listen, icon: const Icon(Icons.mic), label: Text(t('Speak'))),
    if (answer.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(answer, style: const TextStyle(fontWeight: FontWeight.bold))),
    if (pending != null) Row(children: [FilledButton(onPressed: () => confirm(true), child: Text(t('Yes'))), const SizedBox(width: 8), OutlinedButton(onPressed: () => confirm(false), child: Text(t('No')))]),
    ...choices.map((m) => ListTile(dense: true, title: Text('${m['full_name']} (${m['member_code']})'), onTap: () => run(input.text, memberId: m['id']))),
    if (err.isNotEmpty) Text(err, style: const TextStyle(color: Colors.redAccent)),
  ]));
}
