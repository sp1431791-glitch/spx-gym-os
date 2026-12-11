// Attendance engine (pure functions, no DB). Raw events -> visits. Honest rules, no promise of instant detection.
import crypto from 'crypto';
export function distM(a,b){ const R=6371000,r=x=>x*Math.PI/180,dl=r(b.lat-a.lat),dn=r(b.lng-a.lng); const h=Math.sin(dl/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dn/2)**2; return 2*R*Math.asin(Math.sqrt(h)); }
// gym: {lat,lng,geofence_radius_m,min_accuracy_m,min_dwell_seconds}; events: [{kind:'enter'|'exit',occurred_at,lat,lng,accuracy_m,device_event_id}]
export function classify(gym, events){
  const out=[], seen=new Set(); let prev=null;
  const sorted=[...events].sort((a,b)=>new Date(a.occurred_at)-new Date(b.occurred_at));
  for(const e of sorted){
    const r={...e,status:'ok',reason:null};
    if(e.device_event_id){ if(seen.has(e.device_event_id)){ r.status='ignored'; r.reason='duplicate'; out.push(r); continue; } seen.add(e.device_event_id); }
    if(!['enter','exit'].includes(e.kind)){ r.status='rejected'; r.reason='bad_kind'; out.push(r); continue; }
    if(e.accuracy_m==null||e.accuracy_m>gym.min_accuracy_m){ r.status='rejected'; r.reason='low_accuracy'; out.push(r); continue; }
    if(gym.lat==null||gym.lng==null){ r.status='rejected'; r.reason='gym_pin_not_set'; out.push(r); continue; }
    const d=distM(gym,{lat:e.lat,lng:e.lng});
    if(d>gym.geofence_radius_m+e.accuracy_m){ r.status='rejected'; r.reason='outside_geofence'; out.push(r); continue; }
    if(prev){ const dt=(new Date(e.occurred_at)-new Date(prev.occurred_at))/1000; const dd=distM(prev,e);
      if(dt>0&&dd/dt>45){ r.status='rejected'; r.reason='impossible_movement'; out.push(r); continue; } }
    if(prev&&prev.kind===e.kind&&(new Date(e.occurred_at)-new Date(prev.occurred_at))<60000){ r.status='ignored'; r.reason='repeat_within_60s'; out.push(r); continue; }
    out.push(r); prev=e;
  }
  return out;
}
// Pair accepted enter/exit events into visits. A visit needs dwell >= min_dwell_seconds. Open enters are reported as open (not a visit yet).
export function buildVisits(gym, classified){
  const ok=classified.filter(e=>e.status==='ok'); const visits=[], passes=[]; let open=null;
  for(const e of ok){
    if(e.kind==='enter'){ if(!open) open=e; }
    else if(open){ const secs=(new Date(e.occurred_at)-new Date(open.occurred_at))/1000;
      if(secs>=gym.min_dwell_seconds) visits.push({check_in_at:open.occurred_at,check_out_at:e.occurred_at,seconds_inside:Math.round(secs)});
      else passes.push({enter:open.occurred_at,exit:e.occurred_at,seconds:Math.round(secs)});
      open=null; }
  }
  return {visits,passes,open};
}
// ---- rotating QR token: HMAC over gym id + 60 s step. Valid for the current and previous step (max ~2 min). ----
const STEP=60;
export const qrToken=(secret,gymId,now=Date.now())=>{ const s=Math.floor(now/1000/STEP); return `${gymId}.${s}.`+crypto.createHmac('sha256',secret).update(`${gymId}:${s}`).digest('hex').slice(0,24); };
export function verifyQr(secret,token,now=Date.now()){
  const [g,s,sig]=String(token||'').split('.'); if(!g||!s||!sig) return null; const cur=Math.floor(now/1000/STEP);
  for(const k of [cur,cur-1]){ if(+s!==k) continue; const want=crypto.createHmac('sha256',secret).update(`${g}:${k}`).digest('hex').slice(0,24);
    if(sig.length===want.length&&crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(want))) return g; }
  // Permanent (printable) token: same HMAC, step replaced by the word "static". Never expires.
  if(String(s)==='static'){ const want=crypto.createHmac('sha256',secret).update(`${g}:static`).digest('hex').slice(0,24);
    if(sig.length===want.length&&crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(want))) return g; }
  return null;
}
export const qrStaticToken=(secret,gymId)=>`${gymId}.static.`+crypto.createHmac('sha256',secret).update(`${gymId}:static`).digest('hex').slice(0,24);
