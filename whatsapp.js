// Rule-based reply classifier for Hindi / English / Hinglish (NO AI model, NO network). Honest limits:
// it only knows the phrases below; anything unclear gets low confidence and goes to the owner.
const norm = s => String(s||'').toLowerCase().normalize('NFC').replace(/[।.,!?'"]/g,' ').replace(/\s+/g,' ').trim();
const has = (t, list) => list.some(w => t.includes(w));
const ABSENT = ['नहीं आ पाऊंगा','नहीं आ पाऊँगा','नहीं आ पाउंगा','नहीं आ सकूंगा','नहीं आऊंगा','नहीं आऊँगा','nahi aa paunga','nahi aa paaunga','nahi aa sakunga','nahi aaunga','nahi aunga','nahi aa payega','not coming','cant come',"can not come",'cannot come','will not come','wont come','absent','skip today'];
const LEAVE = ['छुट्टी','chutti','chhutti','leave today','on leave','day off','off today','holiday'];
const LATER = ['शाम को आऊंगा','शाम को आऊँगा','बाद में आऊंगा','बाद में आऊँगा','थोड़ी देर में आऊंगा','आता हूं','आऊंगा','आऊँगा','shaam ko aaunga','sham ko aaunga','baad me aaunga','baad mein aaunga','aaunga','aunga','coming later','will come','coming in the evening','coming in evening','later today','in the evening'];
const PRESENT = ['आया था','आयी थी','आई थी','आ गया','पहुंच गया','aaya tha','aya tha','aa gaya','i came','i was there','came today','i am here','present','reached','attended'];
const REASONS = { health:['बीमार','तबीयत','बुखार','चोट','bimar','tabiyat','tabiyat','bukhar','sick','fever','injury','injured','unwell','ill '],
  travelling:['बाहर','सफर','यात्रा','शहर से बाहर','safar','yatra','bahar','travel','trip','out of town'],
  financial:['पैसे','फीस नहीं','आर्थिक','paise','paisa','fees nahi','fee nahi','financial','money problem','afford'],
  pause:['पॉज़','पॉज','रोक','pause','hold my membership','freeze'],
  cancel:['कैंसिल','बंद करना','छोड़ना','छोड़ रहा','cancel','quit','leaving the gym','band karna','chhod'],
  busy:['काम','व्यस्त','busy','kaam','vyast','meeting','work']};
export function classifyReply(text){
  const t = norm(text); const out = {attendance:null, reason:null, confidence:0.3, needs_review:true, matched:[]};
  if(!t) return out;
  // order matters: "can't come" must win over "come"; a negative phrase must win over a positive one.
  const tests = [['absent',ABSENT],['leave',LEAVE],['present',PRESENT],['coming_later',LATER]];
  const hits = tests.filter(([k,l])=>has(t,l)).map(([k])=>k);
  if(hits.length){ out.attendance = hits[0]; out.matched = hits; }
  for(const [k,l] of Object.entries(REASONS)) if(has(t,l)){ out.reason = k; if(k==='cancel') break; }
  if(!out.reason && ['absent','leave'].includes(out.attendance)) out.reason = null;
  if(out.attendance){
    const clean = hits.length===1 || (hits[0]==='absent'&&hits.every(h=>['absent','coming_later'].includes(h))) || (hits[0]==='leave'&&hits.length===1);
    out.confidence = clean ? 0.9 : 0.5;
  } else if(out.reason){ out.confidence = 0.7; }
  // cancel/pause/financial words always go to the owner: the AI never acts on money or membership.
  out.needs_review = out.confidence < 0.8 || ['cancel','pause','financial'].includes(out.reason);
  return out;
}
