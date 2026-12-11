// Phase 4: WhatsApp inbound pipeline + the 10 workflows + Control Center API.
// Everything here is MOCK delivery: messages go to the outbox table, none are sent anywhere.
import crypto from 'crypto';
import {classifyReply} from './whatsapp.js';
// Member-facing messages are Hinglish (Roman script, no Devanagari): most members in this market
// read Hinglish, not English. The two owner-facing ones stay in English, the owner's language.
export const WORKFLOWS=[
 ['wf01','Member registration welcome','Namaste {name}! {gym} me aapka swagat hai. Aapka member ID {code} hai.'],
 ['wf02','Location attendance noted','{name}, aaj ki visit note ho gayi. Dhanyavaad!'],
 ['wf03','WhatsApp confirmation','{name}, aapka jawab note kiya: {status}. Galat ho to bata dein.'],
 ['wf04','Absence follow-up','Hi {name}, {gym} par aap kuch din se nahi aaye. Sab theek hai? Reply karein, hum madad karenge.'],
 ['wf05','Payment reminder + link','Hi {name}, aapka Rs {amount} payment baaki hai. Yahan pay karein: {link}'],
 ['wf06','Membership expiry','Hi {name}, aapka membership {date} ko khatam ho raha hai. Renewal fee: Rs {fee}. Renew karne ke liye reply karein.'],
 ['wf07','Retention','Hi {name}, aap kaafi din se nahi dikhe. Chahein to trainer aapko call kar sakta hai.'],
 ['wf08','Daily gym report','Today: {visits} visits, Rs {collected} collected, {pending} pending payments.'],
 ['wf09','Birthday','Janamdin mubarak {name}! Aaj acchi workout karein.'],
 ['wf10','Failure recovery','Workflow {wf} failed after retries for {name}. Please check.']];
const fill=(t,o)=>String(t).replace(/\{(\w+)\}/g,(m,k)=>o[k]??'');
export function register(c){
  const {R,db,HttpErr,need,audit,todayIST,addDays,D,rateLimit,verifySig}=c;
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const BACKOFF=+process.env.WF_BACKOFF_MS||2000;   // 2s, 4s, 8s in production; tests set it to 1
  async function ensure(gym){ for(const [code,name,tpl] of WORKFLOWS) await db.query(`insert into automation_workflows (gym_id,code,name,config) values ($1,$2,$3,$4) on conflict (gym_id,code) do nothing`,[gym,code,name,JSON.stringify({template:tpl})]); }
  async function ctl(gym){ const {rows:[r]}=await db.query(`select public_config from integration_settings where gym_id=$1 and provider='activepieces'`,[gym]); return {paused:false,absence_days:3,expiry_days:3,retention_days:14,language:'auto',...(r?.public_config||{})}; }
  const failBudget=new Map();   // test hook: gym -> number of deliveries that must fail
  // Deliver one message with duplicate protection, retry with backoff, and failure logging.
  async function deliver(gym,wf,member,vars,key){
    const {rows:[w]}=await db.query(`select id,enabled,config from automation_workflows where gym_id=$1 and code=$2`,[gym,wf]);
    if(!w||!w.enabled) return 'disabled';
    const body=fill(w.config.template,{...vars,name:member?.full_name||''});
    if((await db.query(`select 1 from outbox where gym_id=$1 and dedupe_key=$2`,[gym,key])).rows.length){
      await db.query(`insert into automation_logs (gym_id,workflow_id,idempotency_key,status,attempt) values ($1,$2,$3,'skipped_duplicate',(select coalesce(max(attempt),0)+1 from automation_logs where gym_id=$1 and idempotency_key=$3))`,[gym,w.id,key]); return 'duplicate'; }
    let last='';
    for(let a=1;a<=3;a++){
      try{
        const left=failBudget.get(gym)||0; if(left>0){ failBudget.set(gym,left-1); throw new Error('Simulated provider error (test)'); }
        await db.query(`insert into outbox (gym_id,member_id,workflow_code,template_name,body,dedupe_key) values ($1,$2,$3,$4,$5,$6)`,[gym,member?.id||null,wf,wf,body,key]);
        await db.query(`insert into automation_logs (gym_id,workflow_id,idempotency_key,status,attempt) values ($1,$2,$3,'success',$4)`,[gym,w.id,key,a]); return 'queued';
      }catch(e){ last=e.message; await db.query(`insert into automation_logs (gym_id,workflow_id,idempotency_key,status,attempt,error) values ($1,$2,$3,$4,$5,$6)`,[gym,w.id,key,a<3?'retrying':'failed',a,last]); if(a<3) await sleep(BACKOFF*2**(a-1)); }
    }
    // wf10 failure recovery: alert every owner of the gym (once per key).
    const {rows:owners}=await db.query(`select id from users where gym_id=$1 and role='owner' and deleted_at is null`,[gym]);
    for(const o of owners){ const k='wffail:'+key; if(!(await db.query(`select 1 from notifications where user_id=$1 and prefs_key=$2`,[o.id,k])).rows.length) await db.query(`insert into notifications (gym_id,user_id,title,body,prefs_key) values ($1,$2,$3,$4,$5)`,[gym,o.id,'Automation failed',`${wf} failed after 3 tries for ${member?.full_name||'a member'}: ${last}`,k]); }
    return 'failed';
  }
  async function sweep(gym,code){
    const cfg=await ctl(gym); if(cfg.paused) return {skipped:'paused'};
    await ensure(gym); const today=todayIST(); const res={queued:0,duplicate:0,failed:0,disabled:0,candidates:0};
    const {rows:[g]}=await db.query(`select name from gyms where id=$1`,[gym]);
    const run=async(m,vars,key)=>{ res.candidates++; const r=await deliver(gym,code,m,{gym:g.name,...vars},key); res[r]++; };
    const mem=async sql=>(await db.query(sql,[gym])).rows;
    const optedIn=`exists(select 1 from conversations cv where cv.member_id=m.id and cv.opted_in)`;   // only opted-in members are messaged
    if(code==='wf01') for(const m of await mem(`select m.id,m.full_name,m.member_code code from members m where m.gym_id=$1 and m.deleted_at is null and m.joined_on>=(now() at time zone 'Asia/Kolkata')::date-1 and ${optedIn}`)) await run(m,{code:m.code},`wf01:${m.id}`);
    if(code==='wf02'||code==='wf03') for(const m of await mem(`select distinct m.id,m.full_name from attendance a join members m on m.id=a.member_id where a.gym_id=$1 and a.visit_date=(now() at time zone 'Asia/Kolkata')::date and ${optedIn}`)) await run(m,{status:'present'},`${code}:${m.id}:${today}`);
    if(code==='wf04') for(const m of await mem(`select m.id,m.full_name from members m where m.gym_id=$1 and m.deleted_at is null and m.status='active' and ${optedIn} and not exists(select 1 from attendance a where a.member_id=m.id and a.visit_date>(now() at time zone 'Asia/Kolkata')::date-${+cfg.absence_days}) and m.joined_on<=(now() at time zone 'Asia/Kolkata')::date-${+cfg.absence_days}`)) await run(m,{},`wf04:${m.id}:${today}`);
    if(code==='wf05') for(const p of await mem(`select p.id,p.amount_paise,p.payment_link_url,m.id mid,m.full_name from payments p join members m on m.id=p.member_id where p.gym_id=$1 and p.status='pending' and ${optedIn}`)) await run({id:p.mid,full_name:p.full_name},{amount:p.amount_paise/100,link:p.payment_link_url||'(link to be added by the gym owner)'},`wf05:${p.id}:${today}`);
    if(code==='wf06') for(const x of await mem(`select m.id,m.full_name,x.end_date,coalesce(m.custom_monthly_fee_paise*greatest(1,round(pl.duration_days/30.0)),pl.price_paise) fee_paise from memberships x join members m on m.id=x.member_id join membership_plans pl on pl.id=x.plan_id where x.gym_id=$1 and x.status='active' and x.end_date between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date+${+cfg.expiry_days} and ${optedIn}`)) await run(x,{date:D(x.end_date),fee:x.fee_paise/100},`wf06:${x.id}:${D(x.end_date)}`);
    if(code==='wf07') for(const m of await mem(`select m.id,m.full_name from members m where m.gym_id=$1 and m.deleted_at is null and m.status='active' and ${optedIn} and m.joined_on<=(now() at time zone 'Asia/Kolkata')::date-${+cfg.retention_days} and not exists(select 1 from attendance a where a.member_id=m.id and a.visit_date>(now() at time zone 'Asia/Kolkata')::date-${+cfg.retention_days})`)){
      // Retention only DRAFTS: the owner approves before anything is queued (membership-related, so AI never acts alone).
      const ex=(await db.query(`select 1 from ai_tasks where gym_id=$1 and member_id=$2 and kind='retention_draft' and status in ('needs_review','approved','done')`,[gym,m.id])).rows.length; res.candidates++; if(ex){ res.duplicate++; continue; }
      await db.query(`insert into ai_tasks (gym_id,member_id,kind,input,status) values ($1,$2,'retention_draft','{}','needs_review')`,[gym,m.id]); res.queued++; }
    if(code==='wf08'){ const s=(await db.query(`select (select count(*) from attendance where gym_id=$1 and visit_date=(now() at time zone 'Asia/Kolkata')::date)::int v,(select coalesce(sum(amount_paise),0) from payments where gym_id=$1 and status='paid' and paid_at::date=(now() at time zone 'Asia/Kolkata')::date)::int c,(select count(*) from payments where gym_id=$1 and status='pending')::int p`,[gym])).rows[0];
      const {rows:[w]}=await db.query(`select config from automation_workflows where gym_id=$1 and code='wf08'`,[gym]);
      for(const o of (await db.query(`select id from users where gym_id=$1 and role='owner' and deleted_at is null`,[gym])).rows){ res.candidates++; const k='wf08:'+today; if((await db.query(`select 1 from notifications where user_id=$1 and prefs_key=$2`,[o.id,k])).rows.length){ res.duplicate++; continue; } await db.query(`insert into notifications (gym_id,user_id,title,body,prefs_key) values ($1,$2,'Daily gym report',$3,$4)`,[gym,o.id,fill(w.config.template,{visits:s.v,collected:s.c/100,pending:s.p}),k]); res.queued++; } }
    if(code==='wf09') for(const m of await mem(`select m.id,m.full_name from members m where m.gym_id=$1 and m.deleted_at is null and m.dob is not null and to_char(m.dob,'MM-DD')=to_char((now() at time zone 'Asia/Kolkata')::date,'MM-DD') and ${optedIn}`)) await run(m,{},`wf09:${m.id}:${today.slice(0,4)}`);
    return res;
  }
  // ----- inbound reply pipeline (used by the signed webhook and the owner's test-simulator) -----
  async function inbound(gym,{provider_message_id,phone,text}){
    if(!(await db.query(`select 1 from gyms where id=$1 and status in ('active','trial')`,[gym])).rows.length) return {ignored:'gym not active'};
    const {rows:[m]}=await db.query(`select id,full_name from members where gym_id=$1 and whatsapp_number=$2 and deleted_at is null`,[gym,phone]);
    if(!m) return {ignored:'unknown number'};
    const {rows:[cv]}=await db.query(`insert into conversations (gym_id,member_id,channel,window_expires_at) values ($1,$2,'whatsapp',now()+interval '24 hours') on conflict (gym_id,member_id,channel) do update set window_expires_at=excluded.window_expires_at returning id`,[gym,m.id]);
    const cls=classifyReply(text);
    const ins=await db.query(`insert into messages (gym_id,conversation_id,direction,provider_message_id,body,ai_label,ai_confidence,needs_owner_review) values ($1,$2,'inbound',$3,$4,$5,$6,$7) on conflict (gym_id,provider_message_id) do nothing returning id`,[gym,cv.id,provider_message_id,text,cls.attendance||cls.reason,cls.confidence,cls.needs_review]);
    if(!ins.rows.length) return {duplicate:true};
    const out={classified:cls};
    // Opt-out words stop all messages (opt-in tracking).
    if(/^\s*(stop|unsubscribe|बंद)\s*$/i.test(text)){ await db.query(`update conversations set opted_in=false where id=$1`,[cv.id]); return {...out,opted_out:true}; }
    if(/^\s*(start|yes|हाँ|हां)\s*$/i.test(text)) await db.query(`update conversations set opted_in=true where id=$1`,[cv.id]);
    const today=todayIST();
    const {rows:visit}=await db.query(`select source from attendance where member_id=$1 and visit_date=(now() at time zone 'Asia/Kolkata')::date and source<>'whatsapp_self_report'`,[m.id]);
    const task=async(kind,input,conf)=>db.query(`insert into ai_tasks (gym_id,member_id,kind,input,confidence,status) values ($1,$2,$3,$4,$5,'needs_review')`,[gym,m.id,kind,JSON.stringify(input),conf]);
    if(cls.attendance){
      const say=['present','coming_later'].includes(cls.attendance);
      // GPS/QR evidence vs what the member says: flag, never overwrite.
      if(visit.length&&['absent','leave'].includes(cls.attendance)){ await task('conflict',{said:cls.attendance,evidence:visit[0].source,text},cls.confidence); out.conflict=true; }
      if(cls.attendance==='present'&&!cls.needs_review&&!out.conflict){
        await db.query(`insert into attendance_events (gym_id,member_id,source,kind,occurred_at,device_event_id,raw) values ($1,$2,'whatsapp_self_report','self_report',now(),$3,$4) on conflict do nothing`,[gym,m.id,'wa:'+provider_message_id,JSON.stringify({text})]);
        await db.query(`insert into attendance (gym_id,member_id,visit_date,check_in_at,source) values ($1,$2,$3,now(),'whatsapp_self_report')`,[gym,m.id,today]); out.self_report_recorded=true; }
    }
    if(cls.needs_review||cls.reason&&['cancel','pause','financial'].includes(cls.reason)) await task('classify_reply',{text,label:cls.attendance||cls.reason},cls.confidence);
    if(cls.reason==='cancel') out.note='Cancel request sent to the owner. The member is NOT cancelled automatically.';
    return out;
  }
  // Signed inbound webhook, one URL per gym. Meta signs the raw body with the app secret: X-Hub-Signature-256: sha256=<hex>.
  R('POST','/api/webhooks/whatsapp/:gym',{public:true,raw:true,webhook:true},async({raw,req,params,ip})=>{
    rateLimit('wa:'+ip,300,60e3); const secret=process.env.WHATSAPP_APP_SECRET; if(!secret) throw new HttpErr(503,'WhatsApp app secret is not configured');
    const sig=String(req.headers['x-hub-signature-256']||'').replace(/^sha256=/,''); if(!verifySig(raw,sig,secret)) throw new HttpErr(401,'Bad signature');
    if(!/^[0-9a-f-]{36}$/.test(params.gym)) throw new HttpErr(404,'Not found');
    let j; try{ j=JSON.parse(raw.toString()); }catch{ throw new HttpErr(400,'Bad JSON'); }
    const res=[]; for(const e of j.entry||[]) for(const ch of e.changes||[]) for(const msg of ch.value?.messages||[]) if(msg.id&&msg.from&&msg.text?.body) res.push(await inbound(params.gym,{provider_message_id:msg.id,phone:'+'+String(msg.from).replace(/^\+/,''),text:String(msg.text.body).slice(0,1000)}));
    return {data:{ok:true,processed:res.length}};
  });
  // Owner-only simulator so the pipeline can be tried without WhatsApp. Clearly a test tool.
  R('POST','/api/whatsapp/simulate',{roles:['owner']},async({u,b})=>{ need(b.member_id&&(b.text||'').trim(),'Choose a member and type the reply'); const {rows:[m]}=await db.query(`select whatsapp_number from members where id=$1 and gym_id=$2`,[b.member_id,u.gym_id]); if(!m) throw new HttpErr(404,'Member not found');
    return {data:await inbound(u.gym_id,{provider_message_id:'sim_'+crypto.randomUUID(),phone:m.whatsapp_number,text:String(b.text).slice(0,1000)})}; });
  R('POST','/api/whatsapp/optin',{roles:['owner','staff']},async({u,b})=>{ need(b.member_id,'Choose a member'); const {rows:[m]}=await db.query(`select id from members where id=$1 and gym_id=$2`,[b.member_id,u.gym_id]); if(!m) throw new HttpErr(404,'Member not found');
    await db.query(`insert into conversations (gym_id,member_id,channel,opted_in) values ($1,$2,'whatsapp',$3) on conflict (gym_id,member_id,channel) do update set opted_in=excluded.opted_in`,[u.gym_id,m.id,!!b.opted_in]); await audit(u.gym_id,u.id,u.role,'WA_OPTIN','conversations',m.id,{opted_in:!!b.opted_in}); return {data:{ok:true}}; });
  // ----- Control Center -----
  R('GET','/api/agent/status',{roles:['owner','staff']},async({u})=>{ const g=u.gym_id; await ensure(g); const cfg=await ctl(g); const n=async s=>(await db.query(s,[g])).rows[0].c;
    const {rows:wf}=await db.query(`select id,code,name,enabled,config from automation_workflows where gym_id=$1 order by code`,[g]);
    const wa=(await db.query(`select enabled from integration_settings where gym_id=$1 and provider='whatsapp'`,[g])).rows[0];
    return {data:{paused:cfg.paused,rules:cfg,workflows:wf,
      status:{agent:cfg.paused?'paused':'running',whatsapp:wa?.enabled?'configured':'not configured (credentials to be added by the gym owner)',voice:'ready (test mode, nothing is sent)',automation:cfg.paused?'paused':'ready (mock delivery only)'},
      counters:{sent:await n(`select count(*)::int c from outbox where gym_id=$1`),received:await n(`select count(*)::int c from messages where gym_id=$1 and direction='inbound'`),attendance_updates:await n(`select count(*)::int c from attendance where gym_id=$1 and source='whatsapp_self_report'`),reminders:await n(`select count(*)::int c from outbox where gym_id=$1 and workflow_code in ('wf05','wf06')`),followups:await n(`select count(*)::int c from outbox where gym_id=$1 and workflow_code in ('wf04','wf07')`),failed_workflows:await n(`select count(*)::int c from automation_logs where gym_id=$1 and status='failed'`),pending_approvals:await n(`select count(*)::int c from ai_tasks where gym_id=$1 and status='needs_review'`)}}}; });
  R('PUT','/api/agent/control',{roles:['owner']},async({u,b})=>{ const cur=await ctl(u.gym_id); const n={...cur};
    if(typeof b.paused==='boolean') n.paused=b.paused;
    for(const k of ['absence_days','expiry_days','retention_days']) if(b[k]!=null){ need(Number.isInteger(+b[k])&&+b[k]>=1&&+b[k]<=365,k.replace('_',' ')+' must be 1 to 365'); n[k]=+b[k]; }
    if(b.language!=null){ need(['auto','hi','en','hinglish'].includes(b.language),'Unknown language'); n.language=b.language; }
    await db.query(`insert into integration_settings (gym_id,provider,enabled,public_config) values ($1,'activepieces',true,$2) on conflict (gym_id,provider) do update set public_config=excluded.public_config,updated_at=now()`,[u.gym_id,JSON.stringify(n)]);
    await audit(u.gym_id,u.id,u.role,'AGENT_CONTROL','integration_settings',null,n); return {data:n}; });
  R('PUT','/api/agent/workflows/:code',{roles:['owner']},async({u,params,b})=>{ await ensure(u.gym_id); need(/^wf(0[1-9]|10)$/.test(params.code),'Unknown workflow');
    if(b.template!=null){ need(String(b.template).trim().length>=5&&String(b.template).length<=1000,'Template must be 5 to 1000 characters'); await db.query(`update automation_workflows set config=jsonb_set(config,'{template}',to_jsonb($3::text)) where gym_id=$1 and code=$2`,[u.gym_id,params.code,String(b.template)]); }
    if(typeof b.enabled==='boolean') await db.query(`update automation_workflows set enabled=$3 where gym_id=$1 and code=$2`,[u.gym_id,params.code,b.enabled]);
    await audit(u.gym_id,u.id,u.role,'WORKFLOW_EDIT','automation_workflows',null,{code:params.code}); return {data:{ok:true}}; });
  R('POST','/api/automation/run',{roles:['owner']},async({u,b})=>{ need(/^wf(0[1-9]|10)$/.test(b.code||''),'Unknown workflow'); if(+b.simulate_failures>0) failBudget.set(u.gym_id,Math.min(+b.simulate_failures,10));
    try{ return {data:await sweep(u.gym_id,b.code)}; } finally{ failBudget.delete(u.gym_id); } });
  R('GET','/api/automation/log',{roles:['owner','staff']},async({u})=>({data:(await db.query(`select l.created_at,w.code,w.name,l.status,l.attempt,l.error,l.idempotency_key from automation_logs l left join automation_workflows w on w.id=l.workflow_id where l.gym_id=$1 order by l.created_at desc limit 100`,[u.gym_id])).rows}));
  R('GET','/api/automation/outbox',{roles:['owner','staff']},async({u})=>({data:(await db.query(`select o.created_at,o.workflow_code,o.body,o.status,m.full_name from outbox o left join members m on m.id=o.member_id where o.gym_id=$1 order by o.created_at desc limit 100`,[u.gym_id])).rows}));
  R('GET','/api/ai/review',{roles:['owner','staff']},async({u})=>({data:(await db.query(`select t.id,t.kind,t.input,t.confidence,t.status,t.created_at,m.full_name,m.member_code from ai_tasks t left join members m on m.id=t.member_id where t.gym_id=$1 and t.status='needs_review' order by t.created_at desc limit 100`,[u.gym_id])).rows}));
  // Owner decision on an AI suggestion. Approving a retention draft queues ONE mock message; approving never cancels or refunds anything.
  R('POST','/api/ai/review/:id',{roles:['owner']},async({u,params,b})=>{ need(typeof b.approve==='boolean','Choose approve or reject'); need(b.confirm===true,'The owner must confirm');
    const {rows:[t]}=await db.query(`select * from ai_tasks where id=$1 and gym_id=$2 and status='needs_review'`,[params.id,u.gym_id]); if(!t) throw new HttpErr(404,'Nothing to review');
    await db.query(`update ai_tasks set status=$2,decided_by=$3,decided_at=now() where id=$1`,[t.id,b.approve?'approved':'rejected',u.id]);
    let queued=false; if(b.approve&&t.kind==='retention_draft'){ await ensure(u.gym_id); const {rows:[m]}=await db.query(`select id,full_name from members where id=$1`,[t.member_id]); const {rows:[g]}=await db.query(`select name from gyms where id=$1`,[u.gym_id]); queued=(await deliver(u.gym_id,'wf07',m,{gym:g.name},'wf07:'+t.id))==='queued'; }
    await audit(u.gym_id,u.id,u.role,b.approve?'AI_APPROVED':'AI_REJECTED','ai_tasks',t.id,{kind:t.kind}); return {data:{ok:true,queued,note:b.approve?'Approved. Nothing is cancelled or charged automatically; act on it yourself.':'Rejected.'}}; });

  // ----- Integration settings: secrets are encrypted (AES-256-GCM) and never sent back to any client -----
  const PROV=['whatsapp','razorpay','ai','activepieces','fcm'];
  const encKey=()=>{ const k=process.env.INTEGRATION_KEY; if(!k||k.length<16) throw new HttpErr(503,'Server encryption key (INTEGRATION_KEY) is not set. Ask whoever installs the server.'); return crypto.createHash('sha256').update(k).digest(); };
  R('GET','/api/integrations',{roles:['owner']},async({u})=>{ const {rows}=await db.query(`select provider,enabled,public_config,(secret_ciphertext is not null) as has_secret,updated_at from integration_settings where gym_id=$1`,[u.gym_id]); return {data:PROV.map(p=>rows.find(r=>r.provider===p)||{provider:p,enabled:false,public_config:{},has_secret:false})}; });
  R('PUT','/api/integrations/:provider',{roles:['owner']},async({u,params,b})=>{ need(PROV.includes(params.provider),'Unknown integration'); const pc=b.public_config||{}; need(typeof pc==='object'&&JSON.stringify(pc).length<2000,'Settings too large');
    let ct=null; if(b.secret){ need(String(b.secret).length<=2000,'Secret too long'); const iv=crypto.randomBytes(12); const ci=crypto.createCipheriv('aes-256-gcm',encKey(),iv); const enc=Buffer.concat([ci.update(String(b.secret),'utf8'),ci.final()]); ct=Buffer.concat([iv,ci.getAuthTag(),enc]); }
    await db.query(`insert into integration_settings (gym_id,provider,enabled,public_config,secret_ciphertext) values ($1,$2,$3,$4,$5) on conflict (gym_id,provider) do update set enabled=excluded.enabled,public_config=excluded.public_config,secret_ciphertext=coalesce($5,integration_settings.secret_ciphertext),updated_at=now()`,[u.gym_id,params.provider,!!b.enabled,JSON.stringify(pc),ct]);
    await audit(u.gym_id,u.id,u.role,'INTEGRATION_SAVED','integration_settings',null,{provider:params.provider,secret_changed:!!b.secret}); return {data:{ok:true,note:'Saved. This version still does not send real WhatsApp messages.'}}; });
}
