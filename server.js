// SPX GYM OS server (dev/PWA). Plain Node http + PGlite (Postgres). Every data request runs
// inside a transaction as role "authenticated" with the logged-in user's id, so RLS does the isolation.
import http from 'http'; import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import zlib from 'zlib';
import {openDb} from './db/pgshim.js';
import {loadSchema} from './db/load.js';
import {migrate} from './db/migrate.js';
import {register as registerPhase1} from './phase1.js';
import {register as registerPhase2} from './phase2.js';
import {register as registerBilling} from './billing.js';
import {register as registerInstall,landingFor} from './install.js';
import {startAutoBackup} from './backups.js';
import {seed,asUser,hashPw,checkPw} from './db/seed.js';
import QRCode from 'qrcode';
import {verifyWebhook,rupees} from './payments.js';
import {register as registerAutomation} from './automation.js';
import {parse as parseVoice,skeleton} from './voice.js';
import {register as registerSaas,gate,memberLimitError,hasFeature,planOf} from './saas.js';
import {register as registerReports,toCsv,toPdf} from './reports.js';
import {register as registerFees,feeSummary} from './fees.js';
import {parseImport,normPhone as strictPhone} from './import.js';
import {register as registerAdminAuth} from './adminauth.js';
import {buildExport,fileName} from './exportdata.js';
import {classify,buildVisits,qrToken,qrStaticToken,verifyQr} from './attendance.js';
const __dir = path.dirname(new URL(import.meta.url).pathname);
const PORT = +process.env.PORT || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dir,'data');
fs.mkdirSync(DATA_DIR,{recursive:true});
const SECRET_FILE = path.join(DATA_DIR,'session.secret');
if(!fs.existsSync(SECRET_FILE)) fs.writeFileSync(SECRET_FILE, crypto.randomBytes(32).toString('hex'),{mode:0o600});
const SECRET = process.env.SESSION_SECRET || fs.readFileSync(SECRET_FILE,'utf8');
const OPEN = await openDb({dataDir:DATA_DIR});
export const db = OPEN.db;
export const DB_KIND = OPEN.kind;
const fresh = !(await db.query(`select to_regclass('public.gyms') as t`)).rows[0].t;
if(fresh){ await loadSchema(db); if(process.env.SEED_TEST==='1') await seed(db); await db.query(`insert into platform_plans values ('starter','Starter',49900,'{"members":200}'),('pro','Pro',59900,'{"members":500,"voice":true}') on conflict do nothing`); }
const MIGRATED = await migrate(db); if(MIGRATED.length) console.log('Migrations applied:',MIGRATED.join(', '));
const TEST_BANNER = process.env.SEED_TEST==='1';

// ---------- helpers ----------
const sign = v => v+'.'+crypto.createHmac('sha256',SECRET).update(v).digest('hex');
const unsign = s => { if(!s) return null; const i=s.lastIndexOf('.'); const v=s.slice(0,i); try{ return crypto.timingSafeEqual(Buffer.from(sign(v)),Buffer.from(s))?v:null }catch{return null} };
const cookies = req => Object.fromEntries((req.headers.cookie||'').split(';').map(c=>c.trim().split('=').map(decodeURIComponent)).filter(a=>a[0]));
const gzipOK=(res,n)=>/gzip/.test(String(res.req&&res.req.headers['accept-encoding']||''))&&n>1024;
const send=(res,code,obj,headers={})=>{ const body=JSON.stringify(obj); if(gzipOK(res,body.length)){ const g=zlib.gzipSync(Buffer.from(body)); res.writeHead(code,{'content-type':'application/json','cache-control':'no-store','content-encoding':'gzip','vary':'Accept-Encoding',...headers}); return res.end(g); } res.writeHead(code,{'content-type':'application/json','cache-control':'no-store',...headers}); res.end(body); };
const body = req => new Promise((ok,no)=>{ const c=[]; let n=0; req.on('data',d=>{n+=d.length; if(n>6e6){no(new Error('too large')); req.destroy();} c.push(d)}); req.on('end',()=>ok(Buffer.concat(c))); });
class HttpErr extends Error{ constructor(code,msg){super(msg); this.code=code;} }
const dashCache=new Map();
const checkLen=(v,d=0,key='')=>{ if(d>6) throw new HttpErr(400,'Input is too deeply nested');
  if(typeof v==='string'){ const max=(d===1&&key==='data')?1200000:(d===1&&key==='text')?60000:2000; if(v.length>max) throw new HttpErr(400,'Text is too long (limit '+max+' characters)'); }
  else if(Array.isArray(v)){ if(v.length>500) throw new HttpErr(400,'Too many items'); v.forEach(x=>checkLen(x,d+1)); }
  else if(v&&typeof v==='object') Object.entries(v).forEach(([k,x])=>checkLen(x,d+1,k)); };
const need=(c,m)=>{ if(!c) throw new HttpErr(400,m); };
const hits=new Map();
function rateLimit(key,max,winMs){ const now=Date.now(); const a=(hits.get(key)||[]).filter(t=>now-t<winMs); a.push(now); hits.set(key,a); if(a.length>max) throw new HttpErr(429,'Too many attempts. Try again later.'); }
async function audit(gym,uid,role,action,table,rowId,after){ await db.query(`insert into audit_logs (gym_id,actor_user_id,actor_role,action,table_name,row_id,after) values ($1,$2,$3,$4,$5,$6,$7)`,[gym,uid,role,action,table,rowId||null,after?JSON.stringify(after):null]); }
// Error monitoring: 500s and crashes are stored (message cut to 200 chars, long digit strings and emails removed). Super Admin sees them in Platform health.
const cleanMsg=m=>String(m||'').replace(/[\w.+-]+@[\w.-]+/g,'[email]').replace(/\d{6,}/g,'[number]').slice(0,200);
async function logError(kind,route,status,msg,gym){ try{ await db.query(`insert into error_events (kind,route,status,message,gym_id) values ($1,$2,$3,$4,$5)`,[kind,String(route||'').split('?')[0].slice(0,120),status||null,cleanMsg(msg),gym||null]); }catch(e){ console.error('logError failed',e.message); } }
process.on('uncaughtException',e=>{ console.error('UNCAUGHT',e.message); logError('uncaught','',null,e.message); });
process.on('unhandledRejection',e=>{ console.error('UNHANDLED',e&&e.message); logError('unhandled','',null,e&&e.message); });
// Planner statistics: PGlite has no auto-analyze. Without fresh numbers Postgres picks slow nested-loop joins once a gym has hundreds of members.
let writeCount=0; const analyzeNow=()=>db.query('analyze').catch(e=>console.error('analyze failed',e.message));
await analyzeNow(); setInterval(analyzeNow,10*60e3).unref();
if(DB_KIND==='pglite') startAutoBackup(db,DATA_DIR);
const E164 = /^\+[1-9]\d{7,14}$/;
function normPhone(p){ p=String(p||'').replace(/[\s-]/g,''); if(/^\d{10}$/.test(p)) p='+91'+p; if(/^91\d{10}$/.test(p)) p='+'+p; return p; }
// Fee for one renewal: custom monthly fee x months in the plan (30 days = 1 month, at least 1), else the plan price.
const feeFor=(custom,plan)=>custom?Math.round(custom*Math.max(1,Math.round(plan.duration_days/30))):plan.price_paise;
const parseFee=v=>{ if(v===''||v==null) return null; need(/^\d{1,6}(\.\d{1,2})?$/.test(String(v).trim()),'Monthly fee must be a positive number, up to 2 decimals'); const n=Math.round(+v*100); need(n>0,'Monthly fee must be above zero'); need(n<=10000000,'Monthly fee is too high (maximum 100000 rupees)'); return n; };
// Money a person types. Plain digits only, at most two decimals: no exponent, no minus, no commas,
// and a ceiling, so an extra zero or "1e5" can never be saved as a huge payment.
const parseRupees=(v,maxPaise=10000000)=>{ const s=String(v==null?'':v).trim();
  need(/^\d{1,7}(\.\d{1,2})?$/.test(s),'Enter the amount in digits only, like 1200 or 1200.50');
  const paise=Math.round(+s*100);
  need(paise>=1,'Enter an amount of at least 0.01 rupee');
  need(paise<=maxPaise,'That amount is too high for one entry (maximum '+(maxPaise/100).toLocaleString('en-IN')+'). Check the digits.');
  return paise; };
const IST=d=>new Date(d.getTime()+19800000);
const D=v=>v==null?null:(v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10));
const iso = d => d.toISOString().slice(0,10);
const todayIST=()=>iso(IST(new Date()));
const addDays=(s,n)=>{ const d=new Date(s+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return iso(d); };

const APP_ROLES={member:['member'],owner:['owner','staff'],admin:['super_admin']};
const WRONG_APP={member:'This is a member login. Please use the Member app.',owner:'This is an owner or staff login. Please use the Owner app.',staff:'This is an owner or staff login. Please use the Owner app.',super_admin:'This is the Super Admin login. Please use the Admin app.'};
async function sessionUser(req){
  // A tab that arrived through a demo link carries its own token in a header, so opening the member
  // app in a second tab never signs the owner tab out.
  const demo=req.headers['x-spx-demo'];
  if(demo){ const {rows:[d]}=await db.query(`select user_id,expires_at,revoked_at from demo_links where token=$1`,[String(demo).slice(0,80)]);
    if(!d||d.revoked_at||new Date(d.expires_at)<=new Date()) return null;
    const {rows:[du]}=await db.query(`select id,gym_id,role,full_name,email,language from users where id=$1 and deleted_at is null`,[d.user_id]); return du||null; }
  const v=unsign(cookies(req).spx); if(!v) return null;
  const [uid,exp]=v.split(':'); if(+exp<Date.now()) return null;
  const {rows:[u]}=await db.query(`select id,gym_id,role,full_name,email,language from users where id=$1 and deleted_at is null`,[uid]); return u||null;
}
function rangeOf(q){
  const today=todayIST(); const r=q.range||'month'; let from,to=today;
  if(r==='today') from=today; else if(r==='yesterday'){ from=to=addDays(today,-1); }
  else if(r==='week') from=addDays(today,-6); else if(r==='custom'){ from=q.from; to=q.to; need(/^\d{4}-\d\d-\d\d$/.test(from||'')&&/^\d{4}-\d\d-\d\d$/.test(to||''),'Choose a valid start and end date'); need(from<=to,'Start date must be before end date'); }
  else { from=today.slice(0,8)+'01'; }
  return {from,to,today};
}
const MEMBER_SQL = `select m.id,m.user_id,m.member_code,m.full_name,m.whatsapp_number,m.dob,m.joined_on,m.notes,m.emergency_contact,m.status,m.photo_path,m.trainer_staff_id,m.created_at,m.custom_monthly_fee_paise,
  coalesce(m.custom_monthly_fee_paise, round(p.price_paise*30.0/p.duration_days)::int) as effective_monthly_fee_paise, p.duration_days, p.price_paise as plan_price_paise,
  (select coalesce(sum(amount_paise),0)::int from payments pay where pay.member_id=m.id and pay.status='pending') as pending_paise,
  ms.end_date, ms.start_date, ms.status as ms_status, ms.fee_paise, ms.id as membership_id, p.name as plan_name,
  (select coalesce(sum(amount_paise),0)::int from payments pay where pay.member_id=m.id and pay.status='paid') as paid_paise,
  (select count(*)::int from payments pay where pay.member_id=m.id and pay.status='pending') as pending_payments
  from members m left join lateral (select * from memberships x where x.member_id=m.id order by x.end_date desc, x.created_at desc limit 1) ms on true
  left join membership_plans p on p.id=ms.plan_id`;

// ---------- API routes ----------
const routes=[];
const R=(method,pattern,opts,fn)=>routes.push({method,re:new RegExp('^'+pattern.replace(/:(\w+)/g,'(?<$1>[^/]+)')+'$'),opts,fn});

R('POST','/api/signup',{public:true},async({b,ip,res})=>{
  rateLimit('signup:'+ip,10,3600e3);
  need(b.email&&/^\S+@\S+\.\S+$/.test(b.email),'Enter a valid email'); need((b.password||'').length>=8,'Password must be at least 8 characters');
  need((b.full_name||'').trim(),'Enter your name'); need((b.gym_name||'').trim(),'Enter the gym name');
  const email=b.email.trim().toLowerCase();
  if((await db.query(`select 1 from auth.users where email=$1`,[email])).rows.length) throw new HttpErr(409,'This email is already registered');
  const uid=crypto.randomUUID(), gid=crypto.randomUUID(); const recovery=recoveryCode(); const trialDays=String((await db.query(`select value from platform_settings where key='trial_days'`)).rows[0]?.value||14);
  await db.transaction(async tx=>{
    await tx.query(`insert into gyms (id,name) values ($1,$2)`,[gid,b.gym_name.trim()]);
    await tx.query(`insert into auth.users (id,email,password_hash) values ($1,$2,$3)`,[uid,email,hashPw(b.password)]);
    await tx.query(`insert into users (id,gym_id,role,full_name,email,recovery_hash) values ($1,$2,'owner',$3,$4,$5)`,[uid,gid,b.full_name.trim(),email,hashPw(recovery)]);
    await tx.query(`insert into subscriptions (gym_id,plan,price_paise,status,trial_ends_at) values ($1,'starter',(select price_paise from platform_plans where code='starter'),'trial',now()+($2||' days')::interval)`,[gid,trialDays]);
  });
  await audit(gid,uid,'owner','SIGNUP','gyms',gid);
  return {setCookie:uid,data:{ok:true,recovery_code:recovery}};
});
R('POST','/api/login',{public:true},async({b,ip})=>{
  rateLimit('login:'+ip,20,600e3);
  const who=String(b.email||'').trim(); const usedNumber=!/^\S+@\S+\.\S+$/.test(who);
  let a=null;
  if(/^\S+@\S+\.\S+$/.test(who)){
    const {rows:[r]}=await db.query(`select a.id,a.password_hash from auth.users a join users u on u.id=a.id where a.email=$1 and u.deleted_at is null`,[who.toLowerCase()]); a=r||null;
  }else{
    // A member can log in with the WhatsApp number the gym saved, no email needed.
    const phone=strictPhone(who);
    if(phone){ const rows=(await db.query(`select a.id,a.password_hash from auth.users a join users u on u.id=a.id join members m on m.user_id=u.id where m.whatsapp_number=$1 and m.deleted_at is null and u.deleted_at is null`,[phone])).rows;
      if(rows.length>1) throw new HttpErr(409,'Ye number do gym me hai. Email se login karein.');
      a=rows[0]||null;
      if(!a){ const mem=(await db.query(`select count(*)::int n from members m where m.whatsapp_number=$1 and m.deleted_at is null`,[phone])).rows[0].n;
        if(mem>0) throw new HttpErr(401,'Is number ka login abhi nahi bana. Apne gym se bolein ki wo aapka login banayein.'); } }
  }
  const {rows:[r0]}=await db.query(`select role from users where id=$1`,[a?a.id:'00000000-0000-0000-0000-000000000000']);
  const isSuper=!!(a&&r0&&r0.role==='super_admin');
  if(isSuper){ const lk=await adminCtx.adminLockout(who); if(lk.wait_seconds>0) throw new HttpErr(429,`Too many wrong passwords on this account. Try again in ${lk.wait_seconds>=120?Math.ceil(lk.wait_seconds/60)+' minutes':lk.wait_seconds+' seconds'}.`); }
  const pwOk=!!(a&&a.password_hash&&checkPw(String(b.password||''),a.password_hash));
  if(isSuper) await adminCtx.adminAttempt(who,ip,pwOk);
  if(!pwOk) throw new HttpErr(401,usedNumber?'Wrong mobile number or password':'Wrong email or password');
  if(isSuper){ const t=await P1.checkLoginCode(a.id,b.code); if(t.needed&&!t.ok) throw new HttpErr(401,t.bad?'Wrong or already used authenticator code':'Enter the 6-digit code from your authenticator app'); }
  if(b.app){ const {rows:[ur]}=await db.query(`select role from users where id=$1`,[a.id]); if(!APP_ROLES[b.app]||!APP_ROLES[b.app].includes(ur.role)) throw new HttpErr(403,WRONG_APP[ur.role]||'This login does not belong in this app'); }
  return {setCookie:a.id,ttlSeconds:isSuper?12*3600:undefined,data:{ok:true}};
});
R('POST','/api/logout',{public:true},async()=>({clearCookie:true,data:{ok:true}}));
// Password recovery with no email provider: the recovery code shown once at signup. Rotates on use.
R('POST','/api/password/recover',{public:true},async({b,ip})=>{
  rateLimit('recover:'+ip,10,600e3);
  const email=String(b.email||'').trim().toLowerCase(), code=String(b.code||'').trim().toUpperCase(), pw=String(b.password||'');
  need(/^\S+@\S+\.\S+$/.test(email),'Enter the email you signed up with'); need(code.length>=6,'Enter your recovery code'); need(pw.length>=8,'New password must be at least 8 characters');
  const {rows:[u]}=await db.query(`select id,gym_id,recovery_hash from users where email=$1 and deleted_at is null`,[email]);
  if(!u||!u.recovery_hash||!checkPw(code,u.recovery_hash)) throw new HttpErr(401,'That email and recovery code do not match');
  const fresh=recoveryCode();
  await db.transaction(async tx=>{ await tx.query(`update auth.users set password_hash=$2 where id=$1`,[u.id,hashPw(pw)]); await tx.query(`update users set recovery_hash=$2 where id=$1`,[u.id,hashPw(fresh)]); });
  await audit(u.gym_id,u.id,'owner','PASSWORD_RECOVERED','users',u.id);
  return {data:{ok:true,recovery_code:fresh}};
});
// Anyone logged in can change their own password. They must type the current one.
R('POST','/api/password/change',{noAppGate:true},async({u,b})=>{
  need(String(b.current_password||'').length,'Enter your current password');
  need(String(b.new_password||'').length>=8,'New password must be at least 8 characters');
  need(String(b.new_password)!==String(b.current_password),'The new password must be different from the old one');
  const {rows:[a]}=await db.query(`select password_hash from auth.users where id=$1`,[u.id]);
  if(!a||!checkPw(String(b.current_password),a.password_hash)) throw new HttpErr(400,'Your current password is wrong');
  await db.query(`update auth.users set password_hash=$2 where id=$1`,[u.id,hashPw(String(b.new_password))]);
  await audit(u.gym_id,u.id,u.role,'PASSWORD_CHANGED','users',u.id);
  return {data:{ok:true}};
});
R('GET','/api/me',{noAppGate:true},async({u})=>{
  const gym=u.gym_id?(await db.query(`select id,name,city,address,lat,lng,geofence_radius_m,working_hours,gstin,status,upi_id,absent_days,(logo_ts is not null) as has_logo,(cover_ts is not null) as has_cover,(extract(epoch from logo_ts)*1000)::bigint as logo_v,(extract(epoch from cover_ts)*1000)::bigint as cover_v from gyms where id=$1`,[u.gym_id])).rows[0]:null;
  return {data:{user:u,gym,test_db:TEST_BANNER}};
});
R('PUT','/api/gym',{roles:['owner']},async({u,b})=>{
  const lat=b.lat===''||b.lat==null?null:+b.lat, lng=b.lng===''||b.lng==null?null:+b.lng;
  if(lat!=null) need(lat>=-90&&lat<=90,'Latitude must be between -90 and 90'); if(lng!=null) need(lng>=-180&&lng<=180,'Longitude must be between -180 and 180');
  const rad=+b.geofence_radius_m||100; need(rad>=30&&rad<=500,'Radius must be 30 to 500 metres');
  const gst=(b.gstin||'').trim()||null; if(gst) need(/^[0-9A-Z]{15}$/.test(gst.toUpperCase()),'GSTIN must be 15 letters/numbers');
  const wh=b.working_hours||{}; need(typeof wh==='object','Bad working hours');
  const upi=(b.upi_id==null?'':String(b.upi_id).trim())||null;
  if(upi) need(/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.]{1,30}$/.test(upi),'UPI ID looks wrong. It should look like name@bank (for example 9876501234@ybl)');
  return {tx:async tx=>{ await tx.query(`update gyms set name=$2,city=$3,address=$4,lat=$5,lng=$6,geofence_radius_m=$7,working_hours=$8,gstin=$9,upi_id=$10 where id=$1`,[u.gym_id,String(b.name||'').trim()||'Gym',b.city||null,b.address||null,lat,lng,rad,JSON.stringify(wh),gst?gst.toUpperCase():null,upi]); return {ok:true}; }};
});
R('GET','/api/plans',{roles:['owner','staff']},async()=>({tx:async tx=>(await tx.query(`select id,name,duration_days,price_paise,active from membership_plans order by price_paise`)).rows}));
R('POST','/api/plans',{roles:['owner']},async({u,b})=>{
  need(typeof b.name==='string'&&b.name.trim(),'Enter plan name'); need(b.name.trim().length<=60,'Plan name is too long (limit 60)'); need(+b.duration_days>0&&+b.duration_days<=3650,'Duration must be 1 to 3650 days'); const paise=parseRupees(b.price_rupees,100000000);
  return {tx:async tx=>{ try{ const r=await tx.query(`insert into membership_plans (gym_id,name,duration_days,price_paise) values ($1,$2,$3,$4) returning id`,[u.gym_id,b.name.trim(),+b.duration_days,paise]); return r.rows[0]; }catch(e){ if(/unique/.test(e.message)) throw new HttpErr(409,'A plan with this name already exists'); throw e; } }};
});
R('PATCH','/api/plans/:id',{roles:['owner']},async({u,params,b})=>{
  need(typeof b.name==='string'&&b.name.trim(),'Enter plan name'); need(b.name.trim().length<=60,'Plan name is too long (limit 60)'); need(+b.duration_days>0&&+b.duration_days<=3650,'Duration must be 1 to 3650 days'); const paise=parseRupees(b.price_rupees,100000000);
  return {tx:async tx=>{ try{ const r=await tx.query(`update membership_plans set name=$3,duration_days=$4,price_paise=$5 where id=$1 and gym_id=$2 returning id`,[params.id,u.gym_id,b.name.trim(),+b.duration_days,paise]); if(!r.rows.length) throw new HttpErr(404,'Plan not found'); return r.rows[0]; }catch(e){ if(/unique/.test(e.message)) throw new HttpErr(409,'A plan with this name already exists'); throw e; } }};
});
// A plan members are already on is never deleted: it is stopped, so old memberships keep their name and price.
R('DELETE','/api/plans/:id',{roles:['owner']},async({u,params,b})=>{
  need(b.confirm===true,'Confirm stopping this plan');
  return {tx:async tx=>{ const {rows:[p]}=await tx.query(`select id from membership_plans where id=$1 and gym_id=$2`,[params.id,u.gym_id]); if(!p) throw new HttpErr(404,'Plan not found');
    const used=(await tx.query(`select count(*)::int c from memberships where plan_id=$1`,[params.id])).rows[0].c;
    if(used) await tx.query(`update membership_plans set active=false where id=$1`,[params.id]); else await tx.query(`delete from membership_plans where id=$1`,[params.id]);
    return {stopped:true,kept_for:used}; }};
});
R('GET','/api/staff',{roles:['owner','staff']},async()=>({tx:async tx=>(await tx.query(`select s.id,u.full_name,s.title from staff s join users u on u.id=s.user_id`)).rows}));

R('GET','/api/dashboard',{roles:['owner','staff']},async({u,q})=>{
  const {from,to,today}=rangeOf(q); await genNotifications(u);
  return {tx:async tx=>{
    const one=async(sql,p)=>(await tx.query(sql,p)).rows[0].c;
    const active=`m.deleted_at is null and m.status='active' and exists(select 1 from memberships x where x.member_id=m.id and x.status='active' and x.end_date>=(now() at time zone 'Asia/Kolkata')::date)`;
    return {range:{from,to},
      total_members:await one(`select count(*)::int c from members m where m.deleted_at is null`),
      active_members:await one(`select count(*)::int c from members m where ${active}`),
      inactive_members:await one(`select count(*)::int c from members m where m.deleted_at is null and not (${active})`),
      new_members:await one(`select count(*)::int c from members m where m.deleted_at is null and m.joined_on between $1 and $2`,[from,to]),
      expiring_memberships:await one(`select count(*)::int c from memberships x join members m on m.id=x.member_id where m.deleted_at is null and x.status='active' and x.end_date between $1 and $2`,[q.range==='custom'?from:today,q.range==='custom'?to:addDays(today,7)]),
      pending_payments:await one(`select count(*)::int c from payments where status='pending' and (created_at at time zone 'Asia/Kolkata')::date between $1 and $2`,[from,to]),
      pending_amount_paise:await one(`select coalesce(sum(amount_paise),0)::int c from payments where status='pending' and (created_at at time zone 'Asia/Kolkata')::date between $1 and $2`,[from,to]),
      expected_monthly_paise:await one(`select coalesce(sum(coalesce(m.custom_monthly_fee_paise, round(p.price_paise*30.0/p.duration_days)::int)),0)::int c from members m join lateral (select plan_id from memberships x where x.member_id=m.id and x.status='active' order by x.end_date desc limit 1) ms on true join membership_plans p on p.id=ms.plan_id where m.deleted_at is null and m.status='active'`),
      attendance:{today_visits:await one(`select count(*)::int c from attendance where visit_date=$1`,[today]),visits:await one(`select count(*)::int c from attendance where visit_date between $1 and $2`,[from,to])},
      dues:await (async()=>{ const f=await feeSummary(tx,today); const cr=(await tx.query(`select coalesce(sum(amount_paise),0)::int c from payments where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2`,[from,to])).rows[0].c; return {pending_paise:f.pending_paise,pending_count:f.pending_count,paid_count:f.paid_count,collected_month_paise:f.collected_month_paise,collected_range_paise:cr}; })(),
      revenue:u.role==='owner'?(await tx.query(`select coalesce(sum(amount_paise) filter (where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2),0)::int collected from payments`,[from,to])).rows[0].collected:null};
  }};
});
if(process.env.SEED_TEST==='1') R('POST','/api/_test/backdate',{roles:['owner']},async({b})=>({tx:async tx=>{ await tx.query(`select set_config('app.manual_entry','on',true)`); const ts=`((now() at time zone 'Asia/Kolkata')::date - ${parseInt(b.days_ago,10)})::timestamp + time '${b.at||'12:00'}'`; await tx.query(`update payments set paid_at=(${ts}) at time zone 'Asia/Kolkata', created_at=(${ts}) at time zone 'Asia/Kolkata' where id=$1`,[b.payment_id]); return {ok:true}; }}));
R('GET','/api/health',{public:true},async()=>{ await db.query('select 1'); return {data:{ok:true}}; });
R('POST','/api/admin/backup',{roles:['super_admin']},async({u,b})=>{ need(b.confirm===true,'Confirm the backup'); need(DB_KIND==='pglite','Backups on disk are not available on the cloud database'); const file=await db.dumpDataDir('gzip'); const buf=Buffer.from(await file.arrayBuffer()); const dir=path.join(DATA_DIR,'backups'); fs.mkdirSync(dir,{recursive:true,mode:0o700}); const name='spx-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.tgz'; fs.writeFileSync(path.join(dir,name),buf,{mode:0o600}); const sha=crypto.createHash('sha256').update(buf).digest('hex'); await audit(null,u.id,u.role,'ADMIN_BACKUP','platform',name,{bytes:buf.length,sha256:sha}); return {data:{file:name,bytes:buf.length,sha256:sha}}; });
if(process.env.SEED_TEST==='1') R('GET','/api/_test/boom',{roles:['owner']},async()=>{ throw new Error('boom test for jane@example.com 9876543210'); });
registerReports({R,HttpErr,need,todayIST,addDays});
registerSaas({R,db,HttpErr,need,audit,rateLimit});
// Super admin setup links, password rule, lockout and attempt log. The context object keeps the helpers.
const adminCtx={R,db,HttpErr,need,audit,rateLimit,hashPw};
registerAdminAuth(adminCtx);
const P1={R,db,HttpErr,need,audit,rateLimit,KEY:SECRET}; registerPhase1(P1); registerPhase2(P1); registerBilling(P1); registerInstall(P1);
registerAutomation({R,db,HttpErr,need,audit,todayIST,addDays,D,rateLimit,verifySig:verifyWebhook});
// ---------- Phase 3: payments ----------
const WEBHOOK_SECRET = () => process.env.RAZORPAY_WEBHOOK_SECRET || '';
const recoveryCode=()=>{ const A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from(crypto.randomBytes(8)).map(x=>A[x%32]).join(''); };
// The next receipt number comes from the highest number already issued, not from a row count: a
// deleted or voided row must never let the same number be handed out twice.
const nextReceipt = async (tx,gym)=>{ const {rows:[r]}=await tx.query(`select coalesce(max(nullif(regexp_replace(receipt_no,'^.*-',''),'')::int),0) n from payments where gym_id=$1 and receipt_no is not null`,[gym]); return 'RC-'+new Date().getUTCFullYear()+'-'+String((r.n||0)+1).padStart(5,'0'); };
R('GET','/api/payments',{roles:['owner','staff']},async({q})=>({tx:async tx=>{
  const st=['pending','paid','failed','refund_requested','refunded','cancelled'].includes(q.status)?q.status:null;
  return (await tx.query(`select p.id,p.amount_paise,p.method,p.status,p.receipt_no,p.paid_at,p.created_at,p.refund_approval,p.provider,p.payment_link_url,p.void_reason,p.voided_at,m.full_name,m.member_code,m.id as member_id from payments p join members m on m.id=p.member_id where ($1::text is null or p.status::text=$1) order by p.created_at desc limit 200`,[st])).rows; }}));
R('GET','/api/revenue',{roles:['owner']},async({q})=>{ const {from,to}=rangeOf(q); return {tx:async tx=>{
  const r=(await tx.query(`select coalesce(sum(amount_paise) filter (where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2),0)::int collected,
    coalesce(sum(amount_paise) filter (where status='pending'),0)::int pending, coalesce(sum(amount_paise) filter (where status='refunded' and (created_at at time zone 'Asia/Kolkata')::date between $1 and $2),0)::int refunded,
    coalesce(sum(amount_paise) filter (where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2 and method='cash'),0)::int cash,
    coalesce(sum(amount_paise) filter (where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2 and method='upi_manual'),0)::int upi,
    coalesce(sum(amount_paise) filter (where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2 and method='razorpay'),0)::int online,
    coalesce(sum(amount_paise) filter (where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2 and method='card'),0)::int card,
    coalesce(sum(amount_paise) filter (where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2 and method='other'),0)::int other from payments`,[from,to])).rows[0]; return {range:{from,to},...r}; }}; });
R('POST','/api/payments/manual',{roles:['owner','staff']},async({u,b})=>{
  need(b.member_id,'Choose a member'); const paise=parseRupees(b.amount_rupees); need(['cash','upi_manual','card','other'].includes(b.method),'Choose cash, UPI, card or other');
  return {tx:async tx=>{
    const {rows:[m]}=await tx.query(`select id from members where id=$1 and deleted_at is null`,[b.member_id]); if(!m) throw new HttpErr(404,'Member not found');
    await tx.query(`select set_config('app.manual_entry','on',true)`);
    const rc=await nextReceipt(tx,u.gym_id);
    const r=(await tx.query(`insert into payments (gym_id,member_id,membership_id,amount_paise,method,status,paid_at,receipt_no,created_by) values ($1,$2,$3,$4,$5,'paid',now(),$6,$7) returning id,receipt_no`,[u.gym_id,m.id,b.membership_id||null,paise,b.method,rc,u.id])).rows[0];
    return r; }, after:async r=>audit(u.gym_id,u.id,u.role,'PAYMENT_MANUAL','payments',r.id,{amount_paise:paise,method:b.method})};
});
// Payment link. MOCK MODE: no Razorpay call. A live link needs the owner's Razorpay keys in the server environment.
R('POST','/api/payments/link',{roles:['owner','staff']},async({u,b})=>{
  need(b.member_id,'Choose a member'); const paise=parseRupees(b.amount_rupees);
  const live=!!process.env.RAZORPAY_KEY_ID&&!!process.env.RAZORPAY_KEY_SECRET;
  if(live) throw new HttpErr(501,'Live Razorpay calls are not built in this version. Remove the keys to use test mode.');
  return {tx:async tx=>{
    const {rows:[m]}=await tx.query(`select id from members where id=$1 and deleted_at is null`,[b.member_id]); if(!m) throw new HttpErr(404,'Member not found');
    const order='order_MOCK_'+crypto.randomBytes(6).toString('hex');
    const r=(await tx.query(`insert into payments (gym_id,member_id,membership_id,amount_paise,method,status,provider,provider_order_id,payment_link_url,created_by) values ($1,$2,$3,$4,'razorpay','pending','razorpay_mock',$5,$6,$7) returning id,provider_order_id`,[u.gym_id,m.id,b.membership_id||null,paise,order,'mock://pay/'+order,u.id])).rows[0];
    return {...r,mode:'mock',note:'Test mode. This link is not real. The payment becomes paid only after a signed webhook arrives.'}; }};
});
R('POST','/api/payments/:id/cancel',{roles:['owner','staff']},async({u,params})=>({tx:async tx=>{
  const r=await tx.query(`update payments set status='cancelled' where id=$1 and status='pending' returning id`,[params.id]); if(!r.rows.length) throw new HttpErr(400,'Only a pending payment can be cancelled'); return {ok:true}; }}));
// Verified webhook. Public route, trusted only through the HMAC signature. Idempotent.
R('POST','/api/webhooks/razorpay',{public:true,raw:true,webhook:true},async({raw,req,ip})=>{
  rateLimit('wh:'+ip,300,60e3);
  const secret=WEBHOOK_SECRET(); if(!secret) throw new HttpErr(503,'Webhook secret is not configured');
  if(!verifyWebhook(raw,req.headers['x-razorpay-signature'],secret)) throw new HttpErr(401,'Bad signature');
  let ev; try{ ev=JSON.parse(raw.toString()); }catch{ throw new HttpErr(400,'Bad JSON'); }
  const eid=String(req.headers['x-razorpay-event-id']||''); need(eid,'Missing event id');
  const pe=ev?.payload?.payment?.entity||{}; need(pe.order_id&&pe.id&&Number.isInteger(pe.amount),'Missing payment details');
  return await db.transaction(async tx=>{
    const ins=await tx.query(`insert into webhook_events (provider,event_id) values ('razorpay',$1) on conflict do nothing returning event_id`,[eid]);
    if(!ins.rows.length) return {data:{ok:true,duplicate:true}};
    const {rows:[p]}=await tx.query(`select id,gym_id,member_id,amount_paise,status from payments where provider_order_id=$1 for update`,[pe.order_id]);
    if(!p) return {data:{ok:true,ignored:'unknown order'}};
    if(ev.event==='payment.failed'){ if(p.status==='pending') await tx.query(`update payments set status='failed' where id=$1`,[p.id]); return {data:{ok:true,status:'failed'}}; }
    if(ev.event!=='payment.captured') return {data:{ok:true,ignored:ev.event}};
    if(pe.amount!==p.amount_paise) return {data:{ok:true,ignored:'amount mismatch'}};   // never credit a mismatched amount
    if(p.status!=='pending') return {data:{ok:true,ignored:'not pending'}};
    await tx.query(`select set_config('app.verified_webhook','on',true)`);
    const rc=await nextReceipt(tx,p.gym_id);
    await tx.query(`update payments set status='paid',paid_at=now(),provider_payment_id=$2,receipt_no=$3 where id=$1`,[p.id,pe.id,rc]);
    await tx.query(`insert into audit_logs (gym_id,action,table_name,row_id,after) values ($1,'PAYMENT_VERIFIED','payments',$2,'{"via":"verified razorpay webhook"}')`,[p.gym_id,p.id]);
    return {data:{ok:true,status:'paid'}};
  });
});
// Voiding a wrong payment: the receipt keeps its number, the reason is stored, and every total,
// due list, report and receipt page recalculates because they only count payments with status 'paid'.
R('POST','/api/payments/:id/void',{roles:['owner']},async({u,params,b})=>{
  const reason=String(b.reason||'').trim(); need(reason.length>=3,'Write why this payment is being voided'); need(reason.length<=200,'Keep the reason under 200 characters');
  return {tx:async tx=>{
    const {rows:[p]}=await tx.query(`select id,status,receipt_no,amount_paise from payments where id=$1 for update`,[params.id]);
    if(!p) throw new HttpErr(404,'Payment not found');
    if(p.status!=='paid') throw new HttpErr(400,'Only a paid payment can be voided');
    await tx.query(`update payments set status='cancelled',void_reason=$2,voided_at=now(),voided_by=$3 where id=$1`,[p.id,reason,u.id]);
    return {ok:true,receipt_no:p.receipt_no,amount_paise:p.amount_paise}; },
    after:async r=>audit(u.gym_id,u.id,u.role,'PAYMENT_VOIDED','payments',params.id,{reason,receipt_no:r.receipt_no,amount_paise:r.amount_paise})};
});
R('POST','/api/payments/:id/refund-request',{roles:['owner','staff']},async({u,params,b})=>{
  need((b.reason||'').trim().length>=3,'Write the reason for the refund');
  return {tx:async tx=>{ const r=await tx.query(`update payments set status='refund_requested',refund_approval='pending' where id=$1 and status='paid' returning id`,[params.id]); if(!r.rows.length) throw new HttpErr(400,'Only a paid payment can be refunded'); return {ok:true}; },
    after:()=>audit(u.gym_id,u.id,u.role,'REFUND_REQUESTED','payments',params.id,{reason:b.reason})};
});
// Owner decision. Approving only records the owner's approval. No money is moved by this app.
R('POST','/api/payments/:id/refund-decision',{roles:['owner']},async({u,params,b})=>{
  need(typeof b.approve==='boolean','Choose approve or reject'); need(b.confirm===true,'The owner must confirm');
  return {tx:async tx=>{
    const {rows:[p]}=await tx.query(`select id,status,refund_approval from payments where id=$1 for update`,[params.id]); if(!p||p.status!=='refund_requested') throw new HttpErr(400,'No refund request to decide');
    if(b.approve) await tx.query(`update payments set refund_approval='approved',status='refunded' where id=$1`,[p.id]);
    else await tx.query(`update payments set refund_approval='rejected',status='paid' where id=$1`,[p.id]);
    return {ok:true,note:b.approve?'Marked refunded. Pay the money back yourself (cash/UPI/Razorpay dashboard); this app does not send money.':'Refund rejected.'}; },
    after:()=>audit(u.gym_id,u.id,u.role,b.approve?'REFUND_APPROVED':'REFUND_REJECTED','payments',params.id)};
});
R('GET','/api/payments/:id/receipt',{roles:['owner','staff']},async({params})=>({tx:async tx=>{
  const {rows:[p]}=await tx.query(`select p.receipt_no,p.amount_paise,p.method,p.paid_at,p.status,p.void_reason,p.voided_at,m.full_name,m.member_code,g.name gym,g.address,g.gstin,pl.name plan,ms.start_date,ms.end_date from payments p join members m on m.id=p.member_id join gyms g on g.id=p.gym_id left join memberships ms on ms.id=p.membership_id left join membership_plans pl on pl.id=ms.plan_id where p.id=$1`,[params.id]);
  if(!p) throw new HttpErr(404,'Payment not found'); if(!p.receipt_no||!['paid','refund_requested','cancelled'].includes(p.status)) throw new HttpErr(400,'A receipt exists only for a paid payment'); return p; }}));
// ---------- Fee collection without a gateway: the owner's UPI ID, the member's UPI intent link ----------
// Nothing here moves money. The member's phone opens their own UPI app; the owner confirms the money arrived.
const upiLink=(pa,pn,paise,note)=>{ const q=new URLSearchParams({pa,pn:pn||'Gym',am:(paise/100).toFixed(2),cu:'INR',tn:(note||'').slice(0,50)}); return 'upi://pay?'+q.toString(); };
const d10x=v=>(v==null?null:(v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10)));
const memberFeeRow=async(tx,member_id)=>{ const {rows:[f]}=await tx.query(`select m.id member_id,m.full_name,m.member_code,m.status member_status,
  ms.id membership_id,ms.start_date,ms.end_date,ms.fee_paise,pl.name plan_name,
  coalesce((select sum(p.amount_paise)::int from payments p where p.member_id=m.id and p.status='paid'
    and (p.membership_id=ms.id or (p.membership_id is null and ms.id is not null and (p.paid_at at time zone 'Asia/Kolkata')::date>=ms.start_date))),0) paid_paise
  from members m
  left join lateral (select * from memberships x where x.member_id=m.id order by x.end_date desc,x.created_at desc limit 1) ms on true
  left join membership_plans pl on pl.id=ms.plan_id where m.id=$1 and m.deleted_at is null`,[member_id]);
  const fee=f.fee_paise||0, paid=f.paid_paise||0, due=f.membership_id?Math.max(fee-paid,0):0;
  const start=d10x(f.start_date), end=d10x(f.end_date);
  const today=todayIST();
  const late=due>0&&start?Math.max(0,Math.round((Date.parse(today)-Date.parse(start))/86400000)):0;
  return {...f,fee_paise:fee,paid_paise:paid,due_paise:due,start_date:start,end_date:end,days_late:late,
    fee_status:!f.membership_id?'no_plan':due===0?'paid':late>0?'overdue':'pending'};
};
R('GET','/api/member/dues',{roles:['member']},async({u})=>{ const m=await asMember(u); return {tx:async tx=>{
  const f=await memberFeeRow(tx,m.id);
  const {rows:[g]}=await tx.query(`select name,upi_id from gyms where id=$1`,[u.gym_id]);
  const {rows:[pend]}=await tx.query(`select id,amount_paise,created_at from payments where member_id=$1 and status='pending' and provider='upi_intent' order by created_at desc limit 1`,[m.id]);
  const link=g.upi_id&&f.due_paise>0?upiLink(g.upi_id,g.name,f.due_paise,'Fee '+f.member_code):null;
  return {gym_name:g.name,upi_id:g.upi_id||null,due_paise:f.due_paise,fee_paise:f.fee_paise,paid_paise:f.paid_paise,
    due_date:f.start_date,end_date:f.end_date,plan_name:f.plan_name||null,fee_status:f.fee_status,days_late:f.days_late,
    upi_link:link,qr_svg:link?await QRCode.toString(link,{type:'svg',margin:1,color:{dark:'#000',light:'#fff'}}):null,
    pending_verification:!!pend,pending_since:pend?pend.created_at:null}; }}; });
// The member tapped the UPI button. Record it as pending verification so the owner knows to check their UPI app.
R('POST','/api/member/upi-intent',{roles:['member']},async({u})=>{ const m=await asMember(u); rateLimit('upi:'+u.id,12,3600e3); return {tx:async tx=>{
  const f=await memberFeeRow(tx,m.id); if(!(f.due_paise>0)) throw new HttpErr(400,'Nothing is due right now.');
  const {rows:[g]}=await tx.query(`select name,upi_id from gyms where id=$1`,[u.gym_id]); if(!g.upi_id) throw new HttpErr(400,'The gym has not set a UPI ID yet.');
  const {rows:[ex]}=await tx.query(`select id from payments where member_id=$1 and status='pending' and provider='upi_intent' and amount_paise=$2 limit 1`,[m.id,f.due_paise]);
  if(!ex){ await tx.query(`select set_config('app.manual_entry','on',true)`);
    await tx.query(`insert into payments (gym_id,member_id,membership_id,amount_paise,method,status,provider,payment_link_url,created_by) values ($1,$2,$3,$4,'upi_manual','pending','upi_intent',$5,$6)`,
      [u.gym_id,m.id,f.membership_id,f.due_paise,upiLink(g.upi_id,g.name,f.due_paise,'Fee '+f.member_code),u.id]); }
  return {ok:true,pending_verification:true}; }}; });
// Owner saw the money in their UPI app: turn the pending record into a paid one with a receipt.
R('POST','/api/payments/:id/confirm',{roles:['owner','staff']},async({u,params})=>{
  return {tx:async tx=>{
    const {rows:[p]}=await tx.query(`select id,member_id,membership_id,amount_paise,method from payments where id=$1 and gym_id=$2 and status='pending'`,[params.id,u.gym_id]);
    if(!p) throw new HttpErr(404,'That payment is not pending.');
    await tx.query(`select set_config('app.manual_entry','on',true)`);
    const rc=await nextReceipt(tx,u.gym_id);
    await tx.query(`update payments set status='paid',paid_at=now(),receipt_no=$2,upi_ref=coalesce(upi_ref,'confirmed by owner') where id=$1`,[p.id,rc]);
    return {ok:true,receipt_no:rc}; },
    after:r=>audit(u.gym_id,u.id,u.role,'PAYMENT_UPI_CONFIRMED','payments',params.id,{receipt_no:r.receipt_no})};
});
R('POST','/api/payments/:id/reject',{roles:['owner','staff']},async({u,params})=>{ return {tx:async tx=>{
  const {rows:[p]}=await tx.query(`select id from payments where id=$1 and gym_id=$2 and status='pending'`,[params.id,u.gym_id]); if(!p) throw new HttpErr(404,'That payment is not pending.');
  await tx.query(`select set_config('app.manual_entry','on',true)`);
  await tx.query(`update payments set status='cancelled' where id=$1`,[p.id]); return {ok:true}; },
  after:()=>audit(u.gym_id,u.id,u.role,'PAYMENT_UPI_REJECTED','payments',params.id)};
});
// ---------- Who stopped coming: members with no visit for N days ----------
R('GET','/api/absentees',{roles:['owner','staff']},async({u,q})=>{ return {tx:async tx=>{
  const {rows:[g]}=await tx.query(`select coalesce(absent_days,7) d from gyms where id=$1`,[u.gym_id]);
  const days=Math.min(Math.max(parseInt(q.days,10)||g.d,1),365);
  const {rows}=await tx.query(`select m.id member_id,m.full_name,m.member_code,m.whatsapp_number,m.status member_status,
      (select max(a.visit_date) from attendance a where a.member_id=m.id) last_visit,
      ms.end_date, ms.status ms_status, pl.name plan_name
    from members m
    left join lateral (select * from memberships x where x.member_id=m.id order by x.end_date desc,x.created_at desc limit 1) ms on true
    left join membership_plans pl on pl.id=ms.plan_id
    where m.deleted_at is null and m.status='active'
    order by m.full_name`);
  const today=todayIST();
  const out=rows.map(r=>{
    const lv=d10x(r.last_visit);
    const since=lv?Math.max(0,Math.round((Date.parse(today)-Date.parse(lv))/86400000)):null;
    const plan=!r.plan_name?'no_plan':(r.end_date&&d10x(r.end_date)<today?'expired':'active');
    return {member_id:r.member_id,full_name:r.full_name,member_code:r.member_code,whatsapp_number:r.whatsapp_number,
      last_visit:lv,days_since:since,plan_name:r.plan_name||null,plan_status:plan,end_date:d10x(r.end_date)};
  }).filter(r=>r.days_since==null||r.days_since>=days);
  out.sort((a,b)=>((b.days_since==null?1e9:b.days_since)-(a.days_since==null?1e9:a.days_since)));
  return {days,count:out.length,rows:out}; }}; });
R('POST','/api/absent-days',{roles:['owner']},async({u,b})=>{
  const d=parseInt(b.days,10); need(d>=1&&d<=365,'Set a number of days between 1 and 365');
  return {tx:async tx=>{ await tx.query(`update gyms set absent_days=$2 where id=$1`,[u.gym_id,d]); return {ok:true,days:d}; },
    after:()=>audit(u.gym_id,u.id,u.role,'ABSENT_DAYS_SET','gyms',u.gym_id,{days:d})};
});
R('GET','/api/member/payments',{roles:['member']},async()=>({tx:async tx=>(await tx.query(`select id,amount_paise,method,status,receipt_no,paid_at,created_at from payments order by created_at desc limit 50`)).rows}));

// ---------- Phase 5: voice commands + retention ----------
const voiceTokens=new Map();
const IST_SQL=`(now() at time zone 'Asia/Kolkata')::date`;
const isHindi=t=>/[\u0900-\u097F]/.test(t);
const findMembers=async(tx,name)=>{ const k=skeleton(name); if(!k) return []; return (await tx.query(`select id,full_name,member_code,status from members where deleted_at is null`)).rows.filter(m=>{ const s=skeleton(m.full_name); return s&&(s===k||s.includes(k)||k.includes(s)); }); };
R('POST','/api/voice/command',{roles:['owner','staff']},async({u,b})=>{
  if(!(await hasFeature(db,u.gym_id,'voice'))) throw new HttpErr(402,'Voice assistant is part of the Pro plan. Ask support to upgrade.');
  const text=String(b.text||'').slice(0,300); need(text.trim(),'Say or type a command'); const lang=b.lang==='en'?'en':'hi'; const p=parseVoice(text); let spoken='';
  const say=(h,e,r)=>{ spoken=lang==='en'?e:h; return lang==='en'?e:r; };
  return {tx:async tx=>{
    const one=async(sql,a)=>(await tx.query(sql,a)).rows[0].c;
    if(p.intent==='members_today'){ const n=await one(`select count(distinct member_id)::int c from attendance where visit_date=${IST_SQL}`); return {intent:p.intent,kind:'read',answer:say(`आज ${n} मेंबर आए।`,`${n} members came today.`,`Aaj ${n} member aaye.`),data:{count:n}}; }
    if(p.intent==='collection'){ if(u.role!=='owner') return {intent:p.intent,kind:'read',answer:say('कलेक्शन सिर्फ़ मालिक सुन सकता है।','Only the owner can hear collection.','Collection sirf owner sun sakta hai.'),denied:true};
      const n=await one(`select coalesce(sum(amount_paise),0)::int c from payments where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date=${IST_SQL}`); return {intent:p.intent,kind:'read',answer:say(`आज का कलेक्शन ${n/100} रुपये है।`,`Today's collection is ${n/100} rupees.`,`Aaj ka collection ${n/100} rupaye hai.`),data:{paise:n}}; }
    if(p.intent==='left_this_month'){ const n=await one(`select count(distinct row_id)::int c from audit_logs where table_name='members' and after->>'status'='cancelled' and (created_at at time zone 'Asia/Kolkata')>=date_trunc('month',${IST_SQL})`); return {intent:p.intent,kind:'read',answer:say(`इस महीने ${n} मेंबर ने जिम छोड़ी।`,`${n} members left this month.`,`Is mahine ${n} member ne gym chhodi.`),data:{count:n}}; }
    if(p.intent==='pending_list'){ const rows=(await tx.query(`select m.id,m.full_name,m.member_code,sum(p.amount_paise)::int paise from payments p join members m on m.id=p.member_id where p.status='pending' and m.deleted_at is null group by m.id,m.full_name,m.member_code order by 4 desc limit 50`)).rows; return {intent:p.intent,kind:'read',answer:say(`${rows.length} मेंबर की फीस बाकी है।`,`${rows.length} members have pending fees.`,`${rows.length} member ki fees baaki hai.`),data:{rows}}; }
    if(p.intent==='add_member_form') return {intent:p.intent,kind:'navigate',answer:say('मेंबर जोड़ने का फॉर्म खोल रहा हूँ।','Opening the add member form.','Member jodne ka form khol raha hoon.'),navigate:'#/add',prefill_name:p.name};
    if(['open_profile','pause_member','get_fee','set_fee'].includes(p.intent)){ if(!p.name) return {intent:p.intent,kind:'read',answer:say('किसका नाम? दोबारा बोलिए।','Which member? Please say the name.','Kiska naam? Dobara boliye.'),unclear:true};
      let ms=await findMembers(tx,p.name); if(b.member_id) ms=ms.filter(m=>m.id===b.member_id); if(!ms.length) return {intent:p.intent,kind:'read',answer:say('इस नाम का कोई मेंबर नहीं मिला।','No member found with that name.','Is naam ka koi member nahi mila.'),not_found:true};
      if(ms.length>1) return {intent:p.intent,kind:'read',answer:say('कई मेंबर मिले। किसे चुनूँ?','More than one member matches. Pick one.','Kai member mile. Kise chunoon?'),choices:ms.map(m=>({id:m.id,full_name:m.full_name,member_code:m.member_code}))};
      const m=ms[0];
      if(p.intent==='open_profile') return {intent:p.intent,kind:'navigate',answer:say(`${m.full_name} की प्रोफाइल खोल रहा हूँ।`,`Opening ${m.full_name}'s profile.`,`${m.full_name} ki profile khol raha hoon.`),navigate:'#/member/'+m.id};
      if(p.intent==='get_fee'){ if(u.role!=='owner') return {intent:p.intent,kind:'read',answer:say('फीस सिर्फ़ मालिक सुन सकता है।','Only the owner can hear fees.','Fee sirf owner sun sakta hai.'),denied:true};
        const f=(await tx.query(`${MEMBER_SQL} where m.id=$1`,[m.id])).rows[0]; const r=f.effective_monthly_fee_paise==null?null:f.effective_monthly_fee_paise/100; if(r==null) return {intent:p.intent,kind:'read',answer:say(`${m.full_name} का कोई प्लान नहीं है।`,`${m.full_name} has no plan yet.`,`${m.full_name} ka koi plan nahi hai.`)};
        return {intent:p.intent,kind:'read',answer:say(`${m.full_name} की महीने की फीस ${r} रुपये है।`,`${m.full_name}'s monthly fee is ${r} rupees.`,`${m.full_name} ki mahine ki fee ${r} rupaye hai.`),data:{rupees:r,custom:f.custom_monthly_fee_paise!=null}}; }
      if(p.intent==='set_fee'){ if(u.role!=='owner') return {intent:p.intent,kind:'write',answer:say('फीस सिर्फ़ मालिक बदल सकता है।','Only the owner can change a fee.','Fee sirf owner badal sakta hai.'),denied:true};
        const paise=parseFee(p.amount); const tk=crypto.randomUUID(); voiceTokens.set(tk,{uid:u.id,gym:u.gym_id,member:m.id,name:m.full_name,action:'set_fee',paise,exp:Date.now()+120e3});
        return {intent:p.intent,kind:'write',needs_confirmation:true,token:tk,answer:say(`${m.full_name} की महीने की फीस ${paise/100} रुपये करूँ? हाँ या नहीं बोलिए।`,`Set ${m.full_name}'s monthly fee to ${paise/100} rupees? Yes or No.`,`${m.full_name} ki mahine ki fee ${paise/100} rupaye karoon? Haan ya nahi boliye.`)}; }
      const token=crypto.randomUUID(); voiceTokens.set(token,{uid:u.id,gym:u.gym_id,member:m.id,name:m.full_name,action:'pause',exp:Date.now()+120e3});
      return {intent:p.intent,kind:'write',needs_confirmation:true,token,answer:say(`${m.full_name} (${m.member_code}) को पॉज़ करूँ? पुष्टि करें।`,`Pause ${m.full_name} (${m.member_code})? Please confirm.`,`${m.full_name} (${m.member_code}) ko pause karoon? Pushti karein.`)}; }
    return {intent:p.intent==='none'?'none':'unknown',kind:'read',answer:say('समझ नहीं आया। जैसे बोलिए: "आज कितने मेंबर आए?"','Not understood. Try: "How many members came today?"','Samajh nahi aaya. Aise boliye: "aaj kitne member aaye"')};
  },after:d=>{ d.speak=spoken; }};
});
R('POST','/api/voice/confirm',{roles:['owner','staff']},async({u,b})=>{
  const t=voiceTokens.get(String(b.token||'')); voiceTokens.delete(String(b.token||'')); need(t&&t.uid===u.id&&t.gym===u.gym_id&&t.exp>Date.now(),'This confirmation expired. Say the command again.'); need(b.confirm===true,'Not confirmed');
  if(t.action==='set_fee'){ if(u.role!=='owner') throw new HttpErr(403,'Only the owner can change the monthly fee');
    return {tx:async tx=>{ const old=(await tx.query(`select custom_monthly_fee_paise f from members where id=$1 and deleted_at is null`,[t.member])).rows[0]; if(!old) throw new HttpErr(404,'Member not found'); await tx.query(`update members set custom_monthly_fee_paise=$2 where id=$1`,[t.member,t.paise]); return {ok:true,done:'fee',name:t.name,old:old.f,_old:old.f}; },
      after:async d=>{ await audit(u.gym_id,u.id,u.role,'MEMBER_FEE_CHANGED','members',t.member,{old_fee_paise:d._old,new_fee_paise:t.paise,changed_by:u.full_name,via:'voice, confirmed'}); delete d._old; }}; }
  return {tx:async tx=>{ const r=await tx.query(`update members set status='paused' where id=$1 and deleted_at is null and status='active'`,[t.member]); if(!(r.rowCount??r.affectedRows)) throw new HttpErr(409,'Only an active member can be paused'); await tx.query(`update memberships set status='paused' where member_id=$1 and status='active'`,[t.member]); return {ok:true,done:'paused',name:t.name}; },
    after:()=>audit(u.gym_id,u.id,u.role,'VOICE_PAUSE_CONFIRMED','members',t.member)};
});
R('POST','/api/voice/cancel',{roles:['owner','staff']},async({b})=>{ voiceTokens.delete(String(b.token||'')); return {data:{ok:true}}; });
R('GET','/api/retention/inactive',{roles:['owner','staff']},async({q})=>{ const days=q.days===undefined?14:+q.days; need(Number.isInteger(days)&&days>=1&&days<=365,'Days must be 1 to 365');
  return {tx:async tx=>(await tx.query(`select m.id,m.full_name,m.member_code,m.whatsapp_number,(select max(visit_date) from attendance a where a.member_id=m.id) last_visit from members m where m.deleted_at is null and m.status='active' and m.joined_on<=${IST_SQL}-$1::int and not exists(select 1 from attendance a where a.member_id=m.id and a.visit_date>${IST_SQL}-$1::int) order by last_visit nulls first limit 200`,[days])).rows};});
R('POST','/api/retention/feedback-request',{roles:['owner','staff']},async({u,b})=>{ need(b.member_id,'Choose a member');
  return {tx:async tx=>{ const {rows:[m]}=await tx.query(`select m.id,m.full_name,g.name gym,(select opted_in from conversations c where c.member_id=m.id and c.channel='whatsapp') oi from members m join gyms g on g.id=m.gym_id where m.id=$1 and m.deleted_at is null`,[b.member_id]); if(!m) throw new HttpErr(404,'Member not found');
    if(!m.oi) throw new HttpErr(409,'This member has not opted in to WhatsApp messages');
    const key='feedback:'+m.id+':'+todayIST().slice(0,7); const ex=await tx.query(`select 1 from outbox where dedupe_key=$1`,[key]); if(ex.rows.length) return {ok:true,duplicate:true};
    await tx.query(`insert into outbox (gym_id,member_id,workflow_code,template_name,body,dedupe_key) values ($1,$2,'feedback','feedback',$3,$4)`,[u.gym_id,m.id,`Hi ${m.full_name}, how was your experience at ${m.gym}? Reply 1 (poor) to 5 (great).`,key]); return {ok:true,queued:true,note:'Saved in the outbox (test mode, not sent).'}; }};
});

async function genNotifications(u){
  const today=todayIST();
  const {rows:ex}=await db.query(`select m.id,m.full_name,x.end_date from memberships x join members m on m.id=x.member_id where x.gym_id=$1 and m.deleted_at is null and x.status='active' and x.end_date between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date+7`,[u.gym_id]);
  for(const e of ex){ const key='expiring:'+e.id+':'+e.end_date;
    const {rows:[pref]}=await db.query(`select enabled from notification_preferences where user_id=$1 and key='expiring'`,[u.id]);
    if(pref&&pref.enabled===false) continue;
    if((await db.query(`select 1 from notifications where user_id=$1 and prefs_key=$2`,[u.id,key])).rows.length) continue;
    await db.query(`insert into notifications (gym_id,user_id,title,body,prefs_key) values ($1,$2,$3,$4,$5)`,[u.gym_id,u.id,'Membership expiring',`${e.full_name}: expires on ${D(e.end_date)}`,key]);
  }
}
R('GET','/api/notifications',{},async({u})=>({tx:async tx=>{
  const rows=(await tx.query(`select id,title,body,read_at,created_at from notifications where user_id=$1 order by created_at desc limit 100`,[u.id])).rows;
  const prefs=(await tx.query(`select key,enabled from notification_preferences where user_id=$1`,[u.id])).rows; return {rows,prefs};}}));
R('PUT','/api/notifications/prefs',{},async({u,b})=>{ need(['expiring','member_added','payment_pending'].includes(b.key),'Unknown preference'); return {tx:async tx=>{
  await tx.query(`insert into notification_preferences (gym_id,user_id,key,enabled) values ($1,$2,$3,$4) on conflict (user_id,key) do update set enabled=excluded.enabled`,[u.gym_id,u.id,b.key,!!b.enabled]); return {ok:true}; }}; });
R('POST','/api/notifications/read',{},async({u})=>({tx:async tx=>{ await tx.query(`update notifications set read_at=now() where user_id=$1 and read_at is null`,[u.id]); return {ok:true}; }}));

R('GET','/api/members',{roles:['owner','staff']},async({q})=>({tx:async tx=>{
  const w=['m.deleted_at is null'], p=[];
  if(q.q){ p.push('%'+q.q.trim()+'%'); w.push(`(m.full_name ilike $${p.length} or m.whatsapp_number ilike $${p.length} or m.member_code ilike $${p.length})`); }
  if(q.filter==='active') w.push(`m.status='active' and ms.end_date>=(now() at time zone 'Asia/Kolkata')::date and ms.status='active'`);
  else if(q.filter==='expiring') w.push(`ms.status='active' and ms.end_date between (now() at time zone 'Asia/Kolkata')::date and (now() at time zone 'Asia/Kolkata')::date+7`);
  else if(q.filter==='expired') w.push(`(ms.end_date<(now() at time zone 'Asia/Kolkata')::date or ms.end_date is null)`);
  else if(q.filter==='paused') w.push(`m.status='paused'`); else if(q.filter==='cancelled') w.push(`m.status='cancelled'`);
  else if(q.filter==='pending') w.push(`exists(select 1 from payments pp where pp.member_id=m.id and pp.status='pending')`);
  return (await tx.query(`${MEMBER_SQL} where ${w.join(' and ')} order by m.created_at desc limit 500`,p)).rows;
}}));
// Paste-import: preview first, nothing is written until the owner confirms.
const importPlans=async()=>(await db.query(`select id,name,price_paise,duration_days from membership_plans where active order by price_paise`)).rows;
R('POST','/api/members/import/preview',{roles:['owner']},async({u,b})=>{
  need(typeof b.text==='string'&&b.text.trim(),'Paste at least one line'); need(b.text.length<=60000,'That list is too long. Paste up to 500 lines at a time.');
  const plans=await importPlans(); const rows=parseImport(b.text,plans);
  need(rows.length<=500,'That is more than 500 members in one go. Split the list.');
  // Numbers already in this gym are flagged in the preview, so the count the owner sees is the count that lands.
  const existing=new Set((await db.query(`select whatsapp_number from members where gym_id=$1 and deleted_at is null`,[u.gym_id])).rows.map(r=>r.whatsapp_number));
  rows.forEach(r=>{ if(!r.error&&r.phone&&existing.has(r.phone)){ r.duplicate=true; r.error='This number is already in your gym, so this line will be skipped'; } });
  return {data:{rows,plans}};
});
R('POST','/api/members/import',{roles:['owner']},async({u,b})=>{
  need(b.confirm===true,'Confirm the import'); need(Array.isArray(b.rows)&&b.rows.length,'Nothing to add'); need(b.rows.length<=500,'Too many rows in one go');
  const plans=await importPlans(); const created=[],failed=[];
  for(const r of b.rows){
    const name=String(r.name||'').trim(), phone=strictPhone(r.phone), plan=plans.find(p=>p.id===r.plan_id);
    if(!plan){ failed.push({name,reason:'Plan not found'}); continue; }
    if(name.length<2){ failed.push({name:name||'(no name)',reason:'No name'}); continue; }
    if(!phone){ failed.push({name,reason:'Mobile number is not valid'}); continue; }
    const start=String(r.start_date||'').match(/^\d{4}-\d{2}-\d{2}$/)?r.start_date:new Date(Date.now()+19800000).toISOString().slice(0,10);
    const fee=r.fee_paise==null?plan.price_paise:Math.round(+r.fee_paise); const pay=r.payment_status==='paid'?'paid':'pending';
    try{
      const id=await db.transaction(async tx=>{
        const dup=(await tx.query(`select 1 from members where gym_id=$1 and whatsapp_number=$2 and deleted_at is null`,[u.gym_id,phone])).rows.length;
        if(dup) throw new HttpErr(409,'This number is already in your gym');
        const m=(await tx.query(`insert into members (gym_id,member_code,full_name,whatsapp_number,joined_on) values ($1,next_member_code($1),$2,$3,$4) returning id,member_code`,[u.gym_id,name,phone,start])).rows[0];
        const end=addDays(start,plan.duration_days);
        const ms=(await tx.query(`insert into memberships (gym_id,member_id,plan_id,start_date,end_date,fee_paise,status) values ($1,$2,$3,$4,$5,$6,'active') returning id`,[u.gym_id,m.id,plan.id,start,end,fee])).rows[0];
        if(fee>0){ await tx.query(`select set_config('app.manual_entry','on',true)`); const rc=pay==='paid'?await nextReceipt(tx,u.gym_id):null;
          await tx.query(`insert into payments (gym_id,member_id,membership_id,amount_paise,method,status,paid_at,receipt_no,created_by) values ($1,$2,$3,$4,'cash',$5,$6,$7,$8)`,[u.gym_id,m.id,ms.id,fee,pay,pay==='paid'?start+'T12:00:00+05:30':null,rc,u.id]); }
        return {id:m.id,member_code:m.member_code};
      });
      created.push({name,phone,member_code:id.member_code,member_id:id.id});
    }catch(e){ failed.push({name,reason:e instanceof HttpErr?e.message:'Could not add this line'}); }
  }
  await audit(u.gym_id,u.id,u.role,'MEMBERS_IMPORTED','members',null,{added:created.length,failed:failed.length});
  return {data:{created,failed}};
});
R('GET','/api/backup/export',{roles:['owner']},async({u})=>{
  const ex=await buildExport(db,u.gym_id);
  await audit(u.gym_id,u.id,u.role,'GYM_BACKUP_EXPORTED','gym',u.gym_id,{bytes:JSON.stringify(ex).length,format:ex.format});
  return {jsonFile:{name:fileName(ex.gym),body:ex}};
});
R('GET','/api/members/export.csv',{roles:['owner']},async({u})=>({csv:true,tx:async tx=>{
  const rows=(await tx.query(`${MEMBER_SQL} where m.deleted_at is null order by m.member_code`)).rows;
  // A leading quote stops a spreadsheet from running a cell as a formula, but it must not be added to
  // an ordinary +91 phone number: that would show up as text in the owner's own export.
  const esc=v=>{ v=v==null?'':String(v); if(/^[=@\t\r]/.test(v)||(/^[+\-]/.test(v)&&!/^[+\-]?\d[\d\s-]*$/.test(v))) v="'"+v; return '"'+v.replace(/"/g,'""')+'"'; };
  const head=['Member ID','Name','WhatsApp','DOB','Joined','Status','Plan','Start','Expiry','Last fee charged (INR)','Paid (INR)','Custom monthly fee (INR)','Effective monthly fee (INR)'];
  const out=[head.map(esc).join(',')].concat(rows.map(r=>[r.member_code,r.full_name,r.whatsapp_number,D(r.dob),D(r.joined_on),r.status,r.plan_name,D(r.start_date),D(r.end_date),r.fee_paise!=null?r.fee_paise/100:'',r.paid_paise/100,r.custom_monthly_fee_paise!=null?r.custom_monthly_fee_paise/100:'',r.effective_monthly_fee_paise!=null?r.effective_monthly_fee_paise/100:''].map(esc).join(',')));
  return out.join('\n'); },after:async(d)=>audit(u.gym_id,u.id,u.role,'EXPORT','members',null,{count:d.split('\n').length-1})}));
R('POST','/api/members',{roles:['owner','staff']},async({u,b})=>{
  { const le=await memberLimitError(db,u.gym_id); if(le) throw new HttpErr(402,le); }
  need(b.full_name==null||typeof b.full_name==='string','Name must be text'); const name=(b.full_name||'').trim(); need(name,'Enter the member name'); need(name.length<=100,'Name is too long (limit 100)');
  const wa=normPhone(b.whatsapp_number); need(E164.test(wa),'Enter a valid WhatsApp number (10 digits or +country code)');
  need(b.plan_id,'Choose a plan'); const today=todayIST(); const start=b.start_date||today;
  need(/^\d{4}-\d\d-\d\d$/.test(start)&&!isNaN(Date.parse(start))&&new Date(start).toISOString().slice(0,10)===start,'Start date is not a real date'); need(start<=addDays(today,366),'Start date is more than a year away'); if(b.dob) need(/^\d{4}-\d\d-\d\d$/.test(b.dob)&&b.dob<=today,'Date of birth cannot be in the future');
  if(b.emergency_contact) need(E164.test(normPhone(b.emergency_contact)),'Emergency contact number is not valid');
  let newCustom=null; if(b.custom_monthly_fee!=null&&b.custom_monthly_fee!==''){ if(u.role!=='owner') throw new HttpErr(403,'Only the owner can set the monthly fee'); newCustom=parseFee(b.custom_monthly_fee); }
  const status=b.payment_status||'pending'; need(['paid','pending'].includes(status),'Payment status must be paid or pending');
  if(status==='paid') need(['cash','upi_manual'].includes(b.payment_method||'cash'),'Manual payment must be cash or UPI');
  return {tx:async tx=>{
    const {rows:[plan]}=await tx.query(`select id,duration_days,price_paise from membership_plans where id=$1`,[b.plan_id]); if(!plan) throw new HttpErr(400,'Plan not found');
    const fee=b.fee_rupees===''||b.fee_rupees==null?feeFor(newCustom,plan):Math.round(+b.fee_rupees*100); need(Number.isFinite(fee)&&fee>=0&&fee<=1e9,'Fee must be between 0 and 1,00,00,000');
    const end=b.end_date||addDays(start,plan.duration_days); need(end>=start,'Expiry cannot be before start');
    let m; try{ m=(await tx.query(`insert into members (gym_id,member_code,full_name,whatsapp_number,dob,emergency_contact,joined_on,trainer_staff_id,notes,custom_monthly_fee_paise) values ($1,next_member_code($1),$2,$3,$4,$5,$6,$7,$8,$9) returning id,member_code`,
      [u.gym_id,name,wa,b.dob||null,b.emergency_contact?normPhone(b.emergency_contact):null,start,b.trainer_staff_id||null,b.notes||null,newCustom])).rows[0]; }
    catch(e){ if(/members_gym_id_whatsapp_number_key|unique/.test(e.message)) throw new HttpErr(409,'A member with this WhatsApp number already exists in your gym'); throw e; }
    const ms=(await tx.query(`insert into memberships (gym_id,member_id,plan_id,start_date,end_date,fee_paise,status) values ($1,$2,$3,$4,$5,$6,'active') returning id`,[u.gym_id,m.id,plan.id,start,end,fee])).rows[0];
    await tx.query(`select set_config('app.manual_entry','on',true)`);
    if(fee>0){ const rc=status==='paid'?await nextReceipt(tx,u.gym_id):null;
      await tx.query(`insert into payments (gym_id,member_id,membership_id,amount_paise,method,status,paid_at,receipt_no,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[u.gym_id,m.id,ms.id,fee,status==='paid'?(b.payment_method||'cash'):'cash',status,status==='paid'?new Date().toISOString():null,rc,u.id]); }
    return {id:m.id,member_code:m.member_code,_fee:newCustom};
  }, after:async d=>{ if(d._fee!=null) await audit(u.gym_id,u.id,u.role,'MEMBER_FEE_CHANGED','members',d.id,{old_fee_paise:null,new_fee_paise:d._fee,changed_by:u.full_name}); delete d._fee; }};
});
R('GET','/api/members/:id',{roles:['owner','staff']},async({u,params})=>({tx:async tx=>{
  const m=(await tx.query(`${MEMBER_SQL} where m.id=$1 and m.deleted_at is null`,[params.id])).rows[0]; if(!m) throw new HttpErr(404,'Member not found');
  const memberships=(await tx.query(`select x.id,x.start_date,x.end_date,x.fee_paise,x.status,p.name plan_name from memberships x join membership_plans p on p.id=x.plan_id where x.member_id=$1 order by x.start_date desc`,[m.id])).rows;
  const payments=(await tx.query(`select id,amount_paise,method,status,paid_at,created_at from payments where member_id=$1 order by created_at desc`,[m.id])).rows;
  const attendance=(await tx.query(`select id,visit_date,check_in_at,check_out_at,source,verified from attendance where member_id=$1 order by visit_date desc limit 50`,[m.id])).rows;
  const conv=(await tx.query(`select summary from conversations where member_id=$1 limit 1`,[m.id])).rows[0]||null;
  return {member:m,memberships,payments,attendance,ai_summary:conv&&conv.summary};
}}));
R('PATCH','/api/members/:id',{roles:['owner','staff']},async({u,params,b})=>{
  const set=[],p=[params.id]; const add=(c,v)=>{ p.push(v); set.push(`${c}=$${p.length}`); };
  if('full_name' in b){ need(typeof b.full_name==='string','Name must be text'); need(b.full_name.trim().length<=100,'Name is too long (limit 100)'); need((b.full_name||'').trim(),'Name cannot be empty'); add('full_name',b.full_name.trim()); }
  if('whatsapp_number' in b){ const w=normPhone(b.whatsapp_number); need(E164.test(w),'Enter a valid WhatsApp number'); add('whatsapp_number',w); }
  if('dob' in b) add('dob',b.dob||null); if('notes' in b) add('notes',b.notes||null);
  if('emergency_contact' in b){ if(b.emergency_contact) need(E164.test(normPhone(b.emergency_contact)),'Emergency contact number is not valid'); add('emergency_contact',b.emergency_contact?normPhone(b.emergency_contact):null); }
  if('trainer_staff_id' in b) add('trainer_staff_id',b.trainer_staff_id||null);
  let feeChange=null; if('custom_monthly_fee' in b){ if(u.role!=='owner') throw new HttpErr(403,'Only the owner can change the monthly fee'); feeChange=parseFee(b.custom_monthly_fee); add('custom_monthly_fee_paise',feeChange); }
  need(set.length,'Nothing to change');
  return {tx:async tx=>{ let oldFee=null; if('custom_monthly_fee' in b){ oldFee=(await tx.query(`select custom_monthly_fee_paise f from members where id=$1`,[params.id])).rows[0]?.f??null; } try{ const r=await tx.query(`update members set ${set.join(',')} where id=$1 and deleted_at is null`,p); if(!(r.rowCount??r.affectedRows)) throw new HttpErr(404,'Member not found'); }catch(e){ if(/unique/.test(e.message)) throw new HttpErr(409,'A member with this WhatsApp number already exists in your gym'); throw e; } return {ok:true,fee_changed:feeChange!==oldFee&&('custom_monthly_fee' in b),_old:oldFee,_new:feeChange}; },
    after:async d=>{ if(d.fee_changed) await audit(u.gym_id,u.id,u.role,'MEMBER_FEE_CHANGED','members',params.id,{old_fee_paise:d._old,new_fee_paise:d._new,changed_by:u.full_name}); delete d._old; delete d._new; }};
});
R('DELETE','/api/members/:id',{roles:['owner']},async({params,b})=>{
  need(b.confirm===true,'Deleting needs confirmation'); // owner-only; soft delete
  return {tx:async tx=>{ const r=await tx.query(`update members set deleted_at=now() where id=$1 and deleted_at is null`,[params.id]); if(!(r.rowCount??r.affectedRows)) throw new HttpErr(404,'Member not found'); return {ok:true}; }};
});
R('POST','/api/members/:id/renew',{roles:['owner','staff']},async({u,params,b})=>{
  need(b.plan_id,'Choose a plan'); const pay=b.payment_status||'pending'; need(['paid','pending'].includes(pay),'Payment status must be paid or pending');
  return {tx:async tx=>{
    const {rows:[plan]}=await tx.query(`select id,duration_days,price_paise from membership_plans where id=$1 and active`,[b.plan_id]); if(!plan) throw new HttpErr(400,'Plan not found');
    const {rows:[m]}=await tx.query(`select id,custom_monthly_fee_paise cf from members where id=$1 and deleted_at is null`,[params.id]); if(!m) throw new HttpErr(404,'Member not found');
    const {rows:[last]}=await tx.query(`select max(end_date) e from memberships where member_id=$1 and status in ('active','expired')`,[m.id]);
    const today=todayIST(); const lastEnd=D(last.e); const start=lastEnd&&lastEnd>=today?addDays(lastEnd,1):today; const end=addDays(start,plan.duration_days);
    await tx.query(`update memberships set status='expired' where member_id=$1 and status='active' and end_date<$2`,[m.id,today]);
    const fee=b.fee_rupees===''||b.fee_rupees==null?feeFor(m.cf,plan):parseRupees(b.fee_rupees);
    const ms=(await tx.query(`insert into memberships (gym_id,member_id,plan_id,start_date,end_date,fee_paise,status) values ($1,$2,$3,$4,$5,$6,'active') returning id`,[u.gym_id,m.id,plan.id,start,end,fee])).rows[0];
    await tx.query(`update members set status='active' where id=$1`,[m.id]);
    await tx.query(`select set_config('app.manual_entry','on',true)`);
    if(fee>0){ const rc=pay==='paid'?await nextReceipt(tx,u.gym_id):null;
      await tx.query(`insert into payments (gym_id,member_id,membership_id,amount_paise,method,status,paid_at,receipt_no,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[u.gym_id,m.id,ms.id,fee,'cash',pay,pay==='paid'?new Date().toISOString():null,rc,u.id]); }
    return {ok:true,start,end};
  }};
});
R('POST','/api/members/:id/pause',{roles:['owner','staff']},async({params,b})=>{ need(b.confirm===true,'Pausing needs confirmation'); return {tx:async tx=>{
  const r=await tx.query(`update members set status='paused' where id=$1 and deleted_at is null and status='active'`,[params.id]); if(!(r.rowCount??r.affectedRows)) throw new HttpErr(409,'Only an active member can be paused');
  await tx.query(`update memberships set status='paused' where member_id=$1 and status='active'`,[params.id]); return {ok:true}; }}; });
R('POST','/api/members/:id/resume',{roles:['owner','staff']},async({params})=>({tx:async tx=>{
  const r=await tx.query(`update members set status='active' where id=$1 and status='paused'`,[params.id]); if(!(r.rowCount??r.affectedRows)) throw new HttpErr(409,'Member is not paused');
  await tx.query(`update memberships set status='active' where member_id=$1 and status='paused'`,[params.id]); return {ok:true}; }}));
R('POST','/api/members/:id/cancel',{roles:['owner']},async({params,b})=>{ need(b.confirm===true,'Cancelling needs the owner to confirm'); return {tx:async tx=>{
  const r=await tx.query(`update members set status='cancelled' where id=$1 and deleted_at is null and status<>'cancelled'`,[params.id]); if(!(r.rowCount??r.affectedRows)) throw new HttpErr(409,'Member is already cancelled or not found');
  await tx.query(`update memberships set status='cancelled', cancel_approval='approved' where member_id=$1 and status in ('active','paused','pending')`,[params.id]); return {ok:true}; }}; });
R('POST','/api/members/:id/photo',{roles:['owner','staff'],raw:true},async({u,params,raw,req})=>{
  const ct=req.headers['content-type']||''; need(/^image\/(jpeg|png|webp)$/.test(ct),'Photo must be JPEG, PNG or WebP'); need(raw.length>0&&raw.length<=2e6,'Photo must be under 2 MB');
  return {tx:async tx=>{
    const ok=(await tx.query(`select 1 from members where id=$1 and deleted_at is null`,[params.id])).rows.length; if(!ok) throw new HttpErr(404,'Member not found');
    const rel=`${u.gym_id}/${params.id}.${ct.split('/')[1]}`; const full=path.join(DATA_DIR,'photos',rel); fs.mkdirSync(path.dirname(full),{recursive:true}); fs.writeFileSync(full,raw);
    await tx.query(`update members set photo_path=$2 where id=$1`,[params.id,rel]); return {ok:true}; }};
});

/* ---- gym logo & cover ---- */
async function saveGymImage(tx,gymId,kind,dataUrl){
  const m=/^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl||''));
  if(!m) throw new HttpErr(400,'Sirf JPG, PNG ya WebP photo chalegi.');
  const buf=Buffer.from(m[3],'base64');
  if(buf.length>600*1024) throw new HttpErr(413,'Photo bahut badi hai. Chhoti photo chunein.');
  const mime=m[1]==='image/jpg'?'image/jpeg':m[1];
  const col=kind==='logo'?'logo':'cover';
  await tx.query(`update gyms set ${col}_data=$2,${col}_mime=$3,${col}_ts=now() where id=$1`,[gymId,buf,mime]);
  return {ok:true,bytes:buf.length};
}
R('POST','/api/gym/image',{roles:['owner','staff']},async({u,b})=>{
  const kind=b.kind==='cover'?'cover':'logo';
  return {tx:async tx=>await saveGymImage(tx,u.gym_id,kind,b.data)};
});
R('GET','/api/gym/brand',{public:true},async({q})=>{
  const id=String(q.gym||'');
  if(!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpErr(404,'Not found');
  const {rows:[g]}=await db.query(`select name,(logo_ts is not null) as has_logo,(extract(epoch from logo_ts)*1000)::bigint as logo_v from gyms where id=$1 and deleted_at is null`,[id]);
  if(!g) throw new HttpErr(404,'Not found');
  return {data:g};
});
R('GET','/api/gym/image',{public:true},async({q})=>{
  const kind=q.kind==='cover'?'cover':'logo';
  const id=String(q.gym||'');
  if(!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpErr(404,'No image');
  const r=(await db.query(`select ${kind}_data as d,${kind}_mime as m from gyms where id=$1 and deleted_at is null`,[id])).rows[0];
  if(!r||!r.d) throw new HttpErr(404,'No image');
  const ext=r.m==='image/png'?'png':r.m==='image/webp'?'webp':'jpg';
  const full=path.join(DATA_DIR,'gymimg',id+'-'+kind+'.'+ext);
  fs.mkdirSync(path.dirname(full),{recursive:true}); fs.writeFileSync(full,r.d);
  return {data:{photo:full}};
});
R('GET','/api/members/:id/photo',{roles:['owner','staff']},async({params})=>({tx:async tx=>{
  const r=(await tx.query(`select photo_path from members where id=$1`,[params.id])).rows[0]; if(!r||!r.photo_path) throw new HttpErr(404,'No photo'); return {photo:path.join(DATA_DIR,'photos',r.photo_path)}; }}));
R('GET','/api/audit',{roles:['owner']},async()=>({tx:async tx=>(await tx.query(`select a.created_at,a.actor_role,a.action,a.table_name,a.row_id,a.after as details,(select full_name from users u where u.id=a.actor_user_id) as actor_name from audit_logs a order by a.id desc limit 100`)).rows}));


// ================= PHASE 2: ATTENDANCE =================
const qrSecret = g => crypto.createHmac('sha256',SECRET).update('qr:'+g).digest('hex');
const asMember = async(u)=>{ const {rows:[m]}=await db.query(`select id,gym_id,full_name,status from members where user_id=$1 and gym_id=$2 and deleted_at is null`,[u.id,u.gym_id]); if(!m) throw new HttpErr(403,'Your login is not linked to a member. Ask the gym owner.'); return m; };
async function hasConsent(gym,member,kind){ const {rows:[c]}=await db.query(`select granted from member_consents where gym_id=$1 and member_id=$2 and kind=$3 order by created_at desc, id desc limit 1`,[gym,member,kind]); return !!(c&&c.granted); }
async function activeMembership(member){ const {rows}=await db.query(`select 1 from memberships where member_id=$1 and status='active' and end_date>=(now() at time zone 'Asia/Kolkata')::date`,[member]); return rows.length>0; }
async function recordVisit(g,m,source,whenIso,kind,evid){
  // one transaction: event + visit (toggle in/out). Events are raw and append-only.
  return db.transaction(async tx=>{
    const ins=await tx.query(`insert into attendance_events (gym_id,member_id,source,kind,occurred_at,device_event_id) values ($1,$2,$3,$4,$5,$6) on conflict do nothing`,[g,m,source,kind==='out'?(source==='manual'?'manual_out':'exit'):(source==='manual'?'manual_in':'scan'),whenIso,evid||null]);
    if(evid&&!(ins.rowCount??ins.affectedRows)) return {duplicate:true};
    const day=iso(IST(new Date(whenIso)));
    const {rows:[open]}=await tx.query(`select id,check_in_at from attendance where member_id=$1 and visit_date=$2 and check_in_at is not null and check_out_at is null order by check_in_at desc limit 1`,[m,day]);
    if(kind==='out'||(kind==='toggle'&&open)){
      if(!open) return {note:'no open visit'};
      if(source!=='manual'&&new Date(whenIso)-new Date(open.check_in_at)<60000) return {duplicate:true,note:'scanned again within 60 seconds, ignored'};
      await tx.query(`update attendance set check_out_at=$2 where id=$1`,[open.id,whenIso]); return {checked:'out',id:open.id};
    }
    if(open) return {duplicate:true,note:'already checked in'};
    const r=await tx.query(`insert into attendance (gym_id,member_id,visit_date,check_in_at,source) values ($1,$2,$3,$4,$5) returning id`,[g,m,day,whenIso,source]); return {checked:'in',id:r.rows[0].id};
  });
}
// Permanent QR for the gym door: same signature scheme, no time step, so it can be printed once.
R('GET','/api/attendance/qr-static',{roles:['owner','staff']},async({u})=>{ const tok=qrStaticToken(qrSecret(u.gym_id),u.gym_id);
  return {data:{token:tok,svg:await QRCode.toString(tok,{type:'svg',margin:2,color:{dark:'#000',light:'#fff'}})}}; });
R('GET','/api/attendance/qr',{roles:['owner','staff']},async({u})=>{ const tok=qrToken(qrSecret(u.gym_id),u.gym_id); return {data:{token:tok,svg:await QRCode.toString(tok,{type:'svg',margin:1,color:{dark:'#000',light:'#fff'}}),valid_seconds:120,refresh_seconds:50}}; });
// Owner wants to see the member app on his own phone. This mints a short-lived demo link for one
// member of his own gym, so the member app opens signed in in a tab of the same browser.
R('POST','/api/members/:id/demo-link',{roles:['owner']},async({u,params})=>{
  const {rows:[m]}=await db.query(`select id,user_id,full_name from members where id=$1 and gym_id=$2 and deleted_at is null`,[params.id,u.gym_id]);
  if(!m) throw new HttpErr(404,'Member not found');
  need(m.user_id,'Is member ka app login abhi nahi bana. Pehle "Member app login banayein" dabayein.');
  // Short life and one at a time: a preview signs in as the member with no password, so the previous
  // preview for this member is switched off the moment a new one is made, and it dies within the hour.
  await db.query(`update demo_links set revoked_at=now() where gym_id=$1 and user_id=$2 and role='member' and label='owner preview' and revoked_at is null`,[u.gym_id,m.user_id]);
  const token=crypto.randomBytes(32).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  await db.query(`insert into demo_links(token,gym_id,user_id,role,label,expires_at) values($1,$2,$3,'member','owner preview', now() + interval '60 minutes')`,[token,u.gym_id,m.user_id]);
  return {data:{url:'/demo/'+token,expires_in_minutes:60,member:m.full_name}};
});
R('POST','/api/members/:id/login',{roles:['owner']},async({u,params,b})=>{
  need((b.password||'').length>=8,'Password must be at least 8 characters');
  const email=String(b.email||'').trim().toLowerCase(); need(!email||/^\S+@\S+\.\S+$/.test(email),'Enter a valid email, or leave it empty');
  const {rows:[m]}=await db.query(`select id,user_id,full_name,whatsapp_number from members where id=$1 and gym_id=$2 and deleted_at is null`,[params.id,u.gym_id]); if(!m) throw new HttpErr(404,'Member not found'); need(!m.user_id,'This member already has a login');
  // No email needed: the member logs in with their WhatsApp number. The internal login key is never shown to anyone.
  const loginKey=email||('m'+String(m.whatsapp_number||'').replace(/[^0-9]/g,'')+'.'+String(m.id).replace(/[^a-z0-9]/gi,'').slice(0,8)+'@members.local');
  if((await db.query(`select 1 from auth.users where email=$1`,[loginKey])).rows.length) throw new HttpErr(409,'This email is already registered');
  const uid=crypto.randomUUID();
  await db.transaction(async tx=>{ await tx.query(`insert into auth.users (id,email,password_hash) values ($1,$2,$3)`,[uid,loginKey,hashPw(b.password)]); await tx.query(`insert into users (id,gym_id,role,full_name,email) values ($1,$2,'member',$3,$4)`,[uid,u.gym_id,m.full_name,email||null]); await tx.query(`update members set user_id=$1 where id=$2`,[uid,m.id]); });
  await audit(u.gym_id,u.id,u.role,'MEMBER_LOGIN_CREATED','members',m.id); return {data:{ok:true,login:m.whatsapp_number||null,email:email||null}};
});
R('POST','/api/members/:id/password',{roles:['owner']},async({u,params,b})=>{
  need(b.confirm===true,'Confirm the password change'); need(String(b.password||'').length>=8,'Password must be at least 8 characters');
  const {rows:[m]}=await db.query(`select id,user_id from members where id=$1 and gym_id=$2 and deleted_at is null`,[params.id,u.gym_id]);
  if(!m) throw new HttpErr(404,'Member not found'); need(m.user_id,'This member has no app login yet');
  await db.query(`update auth.users set password_hash=$2 where id=$1`,[m.user_id,hashPw(String(b.password))]);
  await audit(u.gym_id,u.id,u.role,'MEMBER_PASSWORD_RESET','members',m.id);
  return {data:{ok:true}};
});
R('GET','/api/member/home',{roles:['member']},async({u})=>{ const m=await asMember(u);
  const ms=(await db.query(`select x.end_date,x.status,p.name plan_name from memberships x join membership_plans p on p.id=x.plan_id where x.member_id=$1 order by x.end_date desc limit 1`,[m.id])).rows[0]||null;
  const vis=(await db.query(`select id,visit_date,check_in_at,check_out_at,seconds_inside,source,verified from attendance where member_id=$1 order by check_in_at desc limit 30`,[m.id])).rows;
  const gym=(await db.query(`select name,lat,lng,geofence_radius_m,min_accuracy_m,min_dwell_seconds from gyms where id=$1`,[u.gym_id])).rows[0];
  const end=ms?D(ms.end_date):null;
  const days_left=end?Math.round((Date.parse(end)-Date.parse(todayIST()))/86400000):null;
  const msgs=(await db.query(`select id,title,body,created_at,read_at from gym_messages where member_id=$1 order by created_at desc limit 5`,[m.id])).rows;
  const unread=(await db.query(`select count(*)::int c from gym_messages where member_id=$1 and read_at is null`,[m.id])).rows[0].c;
  return {data:{member:m,membership:ms,days_left,visits:vis,gym,messages:{rows:msgs,unread},consent:{location:await hasConsent(u.gym_id,m.id,'location'),whatsapp:await hasConsent(u.gym_id,m.id,'whatsapp')},
    open_visit:vis.find(v=>v.check_in_at&&!v.check_out_at&&v.visit_date&&D(v.visit_date)===todayIST())||null}}; });
R('POST','/api/member/consent',{roles:['member']},async({u,b})=>{ const m=await asMember(u); need(['location','whatsapp','data_processing'].includes(b.kind),'Unknown consent'); need(typeof b.granted==='boolean','Choose yes or no');
  await db.query(`insert into member_consents (gym_id,member_id,kind,granted,policy_version) values ($1,$2,$3,$4,'2026-12')`,[u.gym_id,m.id,b.kind,b.granted]); await audit(u.gym_id,u.id,u.role,b.granted?'CONSENT_GIVEN':'CONSENT_REVOKED','member_consents',m.id,{kind:b.kind}); return {data:{ok:true}}; });
R('POST','/api/member/checkin',{roles:['member']},async({u,b,ip})=>{ rateLimit('ci:'+u.id,60,3600e3); const m=await asMember(u);
  const g=verifyQr(qrSecret(u.gym_id),b.token); if(!g||g!==u.gym_id) throw new HttpErr(400,'This QR code is not valid or has expired. Scan the current code at the gym.');
  if(m.status==='cancelled') throw new HttpErr(403,'Your membership is cancelled.'); if(!(await activeMembership(m.id))) throw new HttpErr(403,'Your membership is not active. Please renew at the desk.');
  const r=await recordVisit(u.gym_id,m.id,'qr',new Date().toISOString(),'toggle',null); return {data:r}; });
R('POST','/api/member/geo-events',{roles:['member']},async({u,b})=>{ rateLimit('geo:'+u.id,120,3600e3); const m=await asMember(u);
  if(!(await hasConsent(u.gym_id,m.id,'location'))) throw new HttpErr(403,'Location permission is off. Use the gym QR code to check in.');
  need(Array.isArray(b.events)&&b.events.length>0&&b.events.length<=200,'Send 1 to 200 events');
  const gym=(await db.query(`select lat,lng,geofence_radius_m,min_accuracy_m,min_dwell_seconds from gyms where id=$1`,[u.gym_id])).rows[0];
  const now=Date.now(); for(const e of b.events){ need(e&&['enter','exit'].includes(e.kind),'Bad event kind'); const ts=Date.parse(e.occurred_at); need(!isNaN(ts)&&ts<=now+120000&&ts>=now-7*864e5,'Event time is not valid'); need(typeof e.lat==='number'&&typeof e.lng==='number','Event needs lat and lng'); need(typeof e.device_event_id==='string'&&e.device_event_id.length<=64,'Event needs an id'); }
  const cls=classify(gym,b.events); const days=new Set();
  await db.transaction(async tx=>{ for(const e of cls){
    await tx.query(`insert into attendance_events (gym_id,member_id,source,kind,occurred_at,lat,lng,accuracy_m,device_event_id,raw) values ($1,$2,'gps',$3,$4,$5,$6,$7,$8,$9) on conflict do nothing`,[u.gym_id,m.id,e.kind,e.occurred_at,e.lat,e.lng,e.accuracy_m??null,e.device_event_id,JSON.stringify({status:e.status,reason:e.reason})]); days.add(iso(IST(new Date(e.occurred_at)))); } });
  // rebuild derived GPS visits for affected days from ALL stored accepted events (idempotent). Owner-corrected rows are never touched.
  let created=0;
  for(const day of days){ const {rows:evs}=await db.query(`select kind,occurred_at,lat,lng,accuracy_m,device_event_id,raw from attendance_events where member_id=$1 and source='gps' and (occurred_at at time zone 'Asia/Kolkata')::date=$2 order by occurred_at`,[m.id,day]);
    const ok=evs.filter(e=>e.raw&&e.raw.status==='ok').map(e=>({...e,occurred_at:new Date(e.occurred_at).toISOString()})); const v=buildVisits(gym,ok.map(e=>({...e,status:'ok'})));
    await db.transaction(async tx=>{ await tx.query(`delete from attendance where member_id=$1 and visit_date=$2 and source='gps' and corrected_by is null`,[m.id,day]);
      for(const x of v.visits){ await tx.query(`insert into attendance (gym_id,member_id,visit_date,check_in_at,check_out_at,source) values ($1,$2,$3,$4,$5,'gps')`,[u.gym_id,m.id,day,x.check_in_at,x.check_out_at]); created++; } }); }
  const sum={}; for(const e of cls){ const k=e.status==='ok'?'accepted':e.reason; sum[k]=(sum[k]||0)+1; }
  return {data:{summary:sum,visits_after_rebuild:created}}; });
R('POST','/api/attendance/manual',{roles:['owner','staff']},async({u,b})=>{ need(b.member_id,'Choose a member'); need(['in','out'].includes(b.direction),'Choose check-in or check-out');
  const {rows:[m]}=await db.query(`select id from members where id=$1 and gym_id=$2 and deleted_at is null`,[b.member_id,u.gym_id]); if(!m) throw new HttpErr(404,'Member not found');
  const r=await recordVisit(u.gym_id,m.id,'manual',new Date().toISOString(),b.direction==='in'?'in':'out',null); await audit(u.gym_id,u.id,u.role,'MANUAL_'+b.direction.toUpperCase(),'attendance',r.id,r); return {data:r}; });
R('GET','/api/attendance',{roles:['owner','staff']},async({q})=>{ const day=/^\d{4}-\d\d-\d\d$/.test(q.date||'')?q.date:todayIST(); return {tx:async tx=>({date:day,rows:(await tx.query(`select a.id,a.visit_date,a.check_in_at,a.check_out_at,a.seconds_inside,a.source,a.verified,a.correction_reason,(case when a.check_out_at is not null then 'closed' when a.visit_date=(now() at time zone 'Asia/Kolkata')::date then 'inside' else 'no_checkout' end) as open_status,m.full_name,m.member_code from attendance a join members m on m.id=a.member_id where a.visit_date=$1 order by a.check_in_at desc`,[day])).rows})}; });
R('POST','/api/attendance/:id/correct',{roles:['owner']},async({u,params,b})=>{ need((b.reason||'').trim().length>=3,'Write a reason for the correction'); const i=Date.parse(b.check_in_at), o=b.check_out_at?Date.parse(b.check_out_at):null; need(!isNaN(i),'Check-in time is not valid'); if(o!=null) need(!isNaN(o)&&o>=i,'Check-out must be after check-in');
  return {tx:async tx=>{ if(o!=null){ const gm=(await tx.query(`select min_dwell_seconds d from gyms where id=$1`,[u.gym_id])).rows[0]; const min=gm&&gm.d?gm.d:300; if((o-i)/1000<min) throw new HttpErr(400,`A visit must be at least ${Math.round(min/60)} minutes. Make check-out later, or leave it empty.`); } const r=await tx.query(`update attendance set check_in_at=$2,check_out_at=$3,corrected_by=$4,correction_reason=$5 where id=$1`,[params.id,new Date(i).toISOString(),o!=null?new Date(o).toISOString():null,u.id,b.reason.trim()]); if(!(r.rowCount??r.affectedRows)) throw new HttpErr(404,'Visit not found'); return {ok:true}; }}; });

registerFees({R,db,HttpErr,need,audit,todayIST,asMember,rateLimit});

// ---------- HTTP ----------
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://x'); const ip=req.socket.remoteAddress;
  // Security headers on every response. HSTS is sent only when the request came over HTTPS (behind the host's proxy).
  res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('X-Frame-Options','DENY'); res.setHeader('Referrer-Policy','same-origin'); res.setHeader('Permissions-Policy','geolocation=(self), microphone=(self), camera=(self)');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  const https=req.headers['x-forwarded-proto']==='https'||process.env.COOKIE_SECURE==='1'; if(https) res.setHeader('Strict-Transport-Security','max-age=31536000');
  try{
    if(!url.pathname.startsWith('/api/')){
      const LI=/^\/i\/([a-z0-9]+)$/.exec(url.pathname); if(LI){ const h=await landingFor(db,LI[1]); if(!h){ res.writeHead(404,{'content-type':'text/plain'}); return res.end('This link is not valid.'); } res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}); return res.end(h); }
      // Demo link: /demo/<token> signs the visitor in to a demo gym and drops them on that gym's app.
      // The token is random, it expires on its own, and it can be switched off. No password is ever shared.
      const DL=/^\/demo\/([A-Za-z0-9_-]{20,80})\/?$/.exec(url.pathname);
      if(DL){
        const page=(code,title,msg)=>{ res.writeHead(code,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-robots-tag':'noindex'});
          return res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0A0A0B;color:#F2F3F5;font:16px/1.5 Inter,system-ui,sans-serif;padding:24px"><div style="max-width:420px"><h1 style="font-size:22px;margin:0 0 10px">'+title+'</h1><p style="color:#A7ACB3;margin:0">'+msg+'</p></div></body></html>'); };
        try{ rateLimit('demo:'+ip,30,60e3); }catch{ return page(429,'Too many attempts','Wait a minute, then open the link again.'); }
        const {rows:[d]}=await db.query(`select token,user_id,role,expires_at,revoked_at from demo_links where token=$1`,[DL[1]]);
        if(!d) return page(404,'This demo link is not valid','Ask for a fresh demo link.');
        if(d.revoked_at) return page(410,'This demo link was switched off','Ask for a fresh demo link.');
        const left=Math.floor((new Date(d.expires_at).getTime()-Date.now())/1000);
        if(left<60) return page(410,'This demo link has expired','Ask for a fresh demo link.');
        await db.query(`update demo_links set uses=uses+1,last_used_at=now() where token=$1`,[d.token]);
        const ttl=Math.min(left,7*86400);
        res.writeHead(302,{location:'/'+(d.role==='member'?'member':'owner')+'/?d='+encodeURIComponent(d.token),'cache-control':'no-store','x-robots-tag':'noindex',
          'set-cookie':`spx=${encodeURIComponent(sign(d.user_id+':'+(Date.now()+ttl*1000)))}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ttl}${https?'; Secure':''}`});
        return res.end();
      }
      const ADMIN_PATH='/ops-9c4d7b1e6a2f';
      const AP=/^\/(member|owner)$/.exec(url.pathname); if(AP){ res.writeHead(302,{location:'/'+AP[1]+'/'}); return res.end(); }
      if(url.pathname===ADMIN_PATH){ res.writeHead(302,{location:ADMIN_PATH+'/'}); return res.end(); }
      const AI=/^\/(member|owner)\/$/.exec(url.pathname)||(url.pathname===ADMIN_PATH+'/'?[null,'admin']:null); if(AI){ const a=AI[1], nm={member:'SPX GYM Member',owner:'SPX GYM Owner',admin:'SPX GYM Admin'}[a];
        const html=fs.readFileSync(path.join(__dir,'public','index.html'),'utf8').replace('href="manifest.webmanifest"',`href="/${a}/manifest.webmanifest"`).replace('href="icon-192.png"',`href="/${a}/icon-192.png"`).replace('href="apple-touch-icon.png"',`href="/${a}/apple-touch-icon.png"`).replace('<title>SPX GYM OS</title>',`<title>${nm}</title><meta name="apple-mobile-web-app-title" content="${nm}"><script>window.SPX_APP="${a}"</script>`);
        const hbuf=Buffer.from(html);
        if(gzipOK(res,hbuf.length)){ res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-cache','content-encoding':'gzip','vary':'Accept-Encoding'}); return res.end(zlib.gzipSync(hbuf)); }
        res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-cache'}); return res.end(hbuf); }
      let f=url.pathname==='/'?'/index.html':url.pathname; const full=path.normalize(path.join(__dir,'public',f));
      if(!full.startsWith(path.join(__dir,'public'))||!fs.existsSync(full)||fs.statSync(full).isDirectory()){ res.writeHead(404); return res.end('Not found'); }
      const fbuf=fs.readFileSync(full); const ftype=MIME[path.extname(full)]||'application/octet-stream';
      if(gzipOK(res,fbuf.length)&&/^text|json|svg|javascript/.test(ftype)){ res.writeHead(200,{'content-type':ftype,'cache-control':'no-cache','content-encoding':'gzip','vary':'Accept-Encoding'}); return res.end(zlib.gzipSync(fbuf)); }
      res.writeHead(200,{'content-type':ftype,'cache-control':'no-cache'}); return res.end(fbuf);
    }
    const route=routes.map(r=>({r,m:r.re.exec(url.pathname)})).find(x=>x.m&&x.r.method===req.method);
    if(!route) throw new HttpErr(404,'Not found');
    const {r}=route, params=route.m.groups||{}, q=Object.fromEntries(url.searchParams);
    if(req.method!=='GET'&&!r.opts.webhook&&req.headers['x-requested-with']!=='spx') throw new HttpErr(403,'Bad request origin');
    let b={},raw=null; if(['POST','PUT','PATCH','DELETE'].includes(req.method)){ const buf=await body(req); if(r.opts.raw) raw=buf; else if(buf.length) { try{ b=JSON.parse(buf.toString()); }catch{ throw new HttpErr(400,'Bad JSON'); } checkLen(b); } }
    let u=null; if(!r.opts.public){ u=await sessionUser(req); if(!u) throw new HttpErr(401,'Please log in'); if(r.opts.roles&&!r.opts.roles.includes(u.role)) throw new HttpErr(403,'You do not have permission for this'); }
    const xapp=req.headers['x-spx-app']; if(u&&xapp&&!r.opts.noAppGate&&!(APP_ROLES[xapp]||[]).includes(u.role)) throw new HttpErr(403,WRONG_APP[u.role]||'Wrong app for this login');
    if(u){ const ge=await gate(db,u,req.method,url.pathname); if(ge) throw new HttpErr(ge.code,ge.msg); }
    if(req.method==='GET'&&url.pathname==='/api/dashboard'&&u){ // short cache: many people opening the dashboard at once share one answer. Any write clears it.
      const key=u.gym_id+'|'+u.role+'|'+url.search; const hit=dashCache.get(key);
      if(hit&&Date.now()-hit.t<5000) return send(res,200,await hit.p,{});
      const pr=(async()=>{ const o=await r.fn({u,b,q,params,ip,req,raw,res}); return o.tx?await asUser(db,u.id,o.tx):o.data; })(); dashCache.set(key,{t:Date.now(),p:pr}); pr.catch(()=>dashCache.delete(key));
      return send(res,200,await pr,{});
    }
    if(req.method!=='GET') dashCache.clear();
    const out=await r.fn({u,b,q,params,ip,req,raw,res}); if(req.method!=='GET'&&++writeCount%100===0) analyzeNow();
    const headers={};
    if(out.setCookie){ const ttl=(out.ttlSeconds||7*86400)*1000; headers['set-cookie']=`spx=${encodeURIComponent(sign(out.setCookie+':'+(Date.now()+ttl)))}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(ttl/1000)}${https?'; Secure':''}`; }
    if(out.clearCookie) headers['set-cookie']='spx=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
    let data=out.data;
    if(out.tx) data=await asUser(db,u.id,out.tx);
    if(out.after) await out.after(data);
    if(data&&data.photo){ const ext=path.extname(data.photo).slice(1); res.writeHead(200,{'content-type':'image/'+ext,'cache-control':'private, max-age=60'}); return res.end(fs.readFileSync(data.photo)); }
    if(data&&data.columns&&data.fmt&&data.fmt!=='json'){ await audit(u.gym_id,u.id,u.role,'REPORT_EXPORTED','reports',null,{type:data.type,format:data.fmt,from:data.from,to:data.to}); const fn=`spx-${data.type}-${data.from}_${data.to}.${data.fmt}`; if(data.fmt==='csv'){ res.writeHead(200,{'content-type':'text/csv; charset=utf-8','content-disposition':`attachment; filename="${fn}"`}); return res.end(toCsv(data.columns,data.rows)); } res.writeHead(200,{'content-type':'application/pdf','content-disposition':`attachment; filename="${fn}"`}); return res.end(toPdf(data.title,data.sub,data.columns,data.rows)); }
    if(out.csv){ res.writeHead(200,{'content-type':'text/csv; charset=utf-8','content-disposition':'attachment; filename="members.csv"'}); return res.end(data); }
    if(out.jsonFile){ res.writeHead(200,{'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename="'+out.jsonFile.name+'"','cache-control':'no-store'}); return res.end(JSON.stringify(out.jsonFile.body)); }
    send(res,200,data===undefined?{ok:true}:data,headers);
  }catch(e){
    if(e instanceof HttpErr) return send(res,e.code,{error:e.message});
    if(/invalid input syntax for type uuid/.test(e.message)) return send(res,404,{error:'Not found'});
    if(/invalid input syntax|out of range|value too long|numeric field overflow/.test(e.message)) return send(res,400,{error:'One of the values is not valid'});
    if(/row-level security|permission denied/.test(e.message)) return send(res,403,{error:'You do not have permission for this'});
    console.error('ERR',req.method,req.url,e.message); await logError('http_500',req.method+' '+req.url,500,e.message); send(res,500,{error:'Something went wrong. Please try again.'});
  }
});
const HOST=process.env.HOST||(process.env.DATABASE_URL?'0.0.0.0':'127.0.0.1');
if(process.env.NO_LISTEN!=='1') server.listen(PORT,HOST,()=>console.log('SPX GYM OS on http://'+HOST+':'+PORT+(TEST_BANNER?' (TEST DATABASE)':'')));
export {server,addDays};
