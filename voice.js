// Phase 5: command parser for Hindi / English / Hinglish text (speech-to-text happens in the browser).
// Rule based, no AI model. It knows only the commands below; anything else says "not understood".
const DEV={'अ':'a','आ':'a','इ':'i','ई':'i','उ':'u','ऊ':'u','ए':'e','ऐ':'e','ओ':'o','औ':'o','क':'k','ख':'k','ग':'g','घ':'g','च':'c','छ':'c','ज':'j','झ':'j','ट':'t','ठ':'t','ड':'d','ढ':'d','त':'t','थ':'t','द':'d','ध':'d','न':'n','प':'p','फ':'p','ब':'b','भ':'b','म':'m','य':'y','र':'r','ल':'l','व':'v','श':'s','ष':'s','स':'s','ह':'h','ण':'n','क़':'k','ज़':'j','फ़':'p'};
// Consonant skeleton so "राहुल" and "Rahul" compare equal. Matches are always shown to the user before anything changes.
export const skeleton = s => String(s||'').normalize('NFC').toLowerCase().split('').map(ch=>DEV[ch]??(/[a-z]/.test(ch)?ch:'')).join('').replace(/[aeiouyh]/g,'').replace(/(.)\1+/g,'$1');
const norm = s => String(s||'').toLowerCase().normalize('NFC').replace(/[।?!,.]/g,' ').replace(/\s+/g,' ').trim();
const any=(t,l)=>l.some(w=>t.includes(w));
const STOP=new Set(['naye','naya','batao','bataiye','aaj','mujhe','dikhao','jodne','jodo','form','khol','kholo','ka','ki','ke','ko','ek','is','mahine','की','का','के','को','ko','ki','ka','ke','open','kholo','खोलो','profile','प्रोफाइल','प्रोफ़ाइल','show','dikhao','दिखाओ','member','मेंबर','new','नए','नया','add','pause','पॉज़','पॉज','करो','kro','karo','the','of','please','का','नाम','name','इस','को','me','mera','मेरा']);
export function nameFrom(t){ return t.split(' ').filter(w=>w&&!STOP.has(w)).join(' ').trim(); }
export function parse(text){
  const t=norm(text); if(!t) return {intent:'none'};
  const today=any(t,['आज','today','aaj']);
  if(any(t,['फीस','फ़ीस','fee','fees'])&&/\d/.test(t)&&any(t,['कर दो','कर दीजिए','kar do','kardo','kar dijiye','set','badal','बदल','change','kro','करो'])){ const amt=t.match(/\d+(\.\d+)?/)[0]; const DROP=new Set(['फीस','फ़ीस','fees','fee','कर','दो','दीजिए','kar','do','kardo','dijiye','set','badal','बदल','change','kro','करो','rupaye','rupees','रुपये','rs','to','ko','hai','है']); const n=nameFrom(t.replace(/\d+(\.\d+)?/g,' ').split(' ').filter(w=>!DROP.has(w)).join(' ')); return {intent:'set_fee',kind:'write',name:n,amount:amt}; }
  if(any(t,['फीस','फ़ीस','fee'])&&any(t,['कितनी','kitni','kitna','what','how much','क्या','kya'])&&!any(t,['बाकी','pending','due','baki'])){ const DROP=new Set(['फीस','फ़ीस','fee','कितनी','kitni','kitna','hai','है','what','how','much','is','क्या','kya']); const n=nameFrom(t.split(' ').filter(w=>!DROP.has(w)).join(' ')); return {intent:'get_fee',kind:'read',name:n}; }
  if(any(t,['पॉज़','पॉज','pause'])&&nameFrom(t)) return {intent:'pause_member',kind:'write',name:nameFrom(t)};
  if(any(t,['जोड़ने','जोड़ो','add','jodne','jodo'])&&any(t,['फॉर्म','फार्म','form'])){ const n=nameFrom(t.replace(/(जोड़ने|फॉर्म|फार्म|form|jodne|jodo|जोड़ो|खोलो|kholo|open|का|ka|ko|को)/g,' ')); return {intent:'add_member_form',kind:'navigate',name:n||null}; }
  if(any(t,['प्रोफाइल','प्रोफ़ाइल','profile'])) return {intent:'open_profile',kind:'navigate',name:nameFrom(t)};
  if(any(t,['छोड़ी','छोड़ दी','छोड़ा','छोड़','left','quit','cancelled','chhodi','chhod'])&&any(t,['महीने','month','mahine'])) return {intent:'left_this_month',kind:'read'};
  if(any(t,['बाकी','pending','due','baki','bakaya'])&&any(t,['फीस','फ़ीस','fee','fees','payment','भुगतान','लिस्ट','list'])) return {intent:'pending_list',kind:'read'};
  if(any(t,['कलेक्शन','collection','revenue','आमदनी','kamai'])) return {intent:'collection',kind:'read',today};
  if(any(t,['कितने','kitne','how many'])&&any(t,['मेंबर','member','log','लोग'])&&(today||any(t,['आए','आये','aaye','came','आया']))) return {intent:'members_today',kind:'read'};
  return {intent:'unknown'};
}
