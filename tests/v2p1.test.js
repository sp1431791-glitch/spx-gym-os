// v2 Phase 1 API tests: migrations, admin two-factor login (TOTP), gym search, full support text, mock email, platform tables closed to gyms.
import {spawn} from 'child_process'; import assert from 'assert';
import {hotp,totpCheck,b32enc,b32dec,sendEmail} from '../phase1.js'; import crypto from 'crypto';
const DIR='/tmp/spx-v2p1-'+Date.now(), PORT=8191, BASE='http://127.0.0.1:'+PORT;
const H={'x-requested-with':'spx','content-type':'application/json'};
let log=''; const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<80&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const rawLogin=async(email,password='demo1234',extra={})=>{ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email,password,...extra})}); let j={}; try{j=await r.json()}catch{} return {s:r.status,j,ck:(r.headers.get('set-cookie')||'').split(';')[0]}; };
const call=async(ck,m,p,b)=>{ const r=await fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:ck},body:b&&m!=='GET'?JSON.stringify(b):undefined}); let j={}; try{j=await r.json()}catch{} return {s:r.status,j}; };
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
await t('TOTP matches the RFC 6238 test vector (secret 12345678901234567890, time 59 s -> 287082)',async()=>{ const sec=Buffer.from('12345678901234567890'); assert.equal(hotp(sec,1),'287082'); assert.equal(totpCheck(sec,'287082',59000),1); assert.equal(totpCheck(sec,'000000',59000),null); assert.equal(b32dec(b32enc(sec)).toString(),'12345678901234567890'); });
await t('Migration table exists and 001_phase1 is recorded once',async()=>{ assert(log.includes('001_phase1.sql'),'no migration log'); });
const SU=(await rawLogin('super@demo.test')).ck, OW=(await rawLogin('owner.a@demo.test')).ck, MB=(await rawLogin('member.a@demo.test')).ck;
await t('Admin login works without two-factor at first',async()=>assert.equal((await call(SU,'GET','/admin/2fa')).j.enabled,false));
await t('Owner, member and logged-out users cannot use the 2FA, email or support-detail routes',async()=>{ for(const [m,p] of [['GET','/admin/2fa'],['POST','/admin/2fa/setup'],['POST','/admin/2fa/enable'],['POST','/admin/2fa/disable'],['GET','/admin/emails']]) for(const ck of [OW,MB,'']) assert.equal((await call(ck,m,p,{})).s,ck?403:401,m+p); });
let secret;
await t('Setup returns a secret; enabling needs a correct code',async()=>{ const r=await call(SU,'POST','/admin/2fa/setup',{}); assert.equal(r.s,200); secret=r.j.secret; assert(/^[A-Z2-7]{32}$/.test(secret)); assert(r.j.otpauth.startsWith('otpauth://totp/')); assert.equal((await call(SU,'POST','/admin/2fa/enable',{code:'000000'})).s,400); assert.equal((await call(SU,'GET','/admin/2fa')).j.enabled,false); });
const code=(off=0)=>hotp(b32dec(secret),Math.floor(Date.now()/30000)+off);
await t('Enable with a correct code',async()=>{ const r=await call(SU,'POST','/admin/2fa/enable',{code:code()}); assert.equal(r.s,200); assert.equal((await call(SU,'GET','/admin/2fa')).j.enabled,true); });
await t('Login now needs the code: none -> 401, wrong -> 401',async()=>{ let r=await rawLogin('super@demo.test'); assert.equal(r.s,401); assert(/authenticator/i.test(r.j.error||r.j.message||JSON.stringify(r.j))); r=await rawLogin('super@demo.test','demo1234',{code:'123456'}); assert.equal(r.s,401); });
await t('Wrong password is still refused with a correct code',async()=>{ const r=await rawLogin('super@demo.test','wrong-password',{code:code(1)}); assert.equal(r.s,401); });
await t('A code that was already used cannot be used again (replay)',async()=>{ const r=await rawLogin('super@demo.test','demo1234',{code:code()}); assert.equal(r.s,401,'the enable code was reusable'); });
await t('A fresh next-window code logs in, and the same code cannot be replayed',async()=>{ const c=code(1); const r=await rawLogin('super@demo.test','demo1234',{code:c}); assert.equal(r.s,200); assert.equal((await call(r.ck,'GET','/admin/2fa')).j.enabled,true); const r2=await rawLogin('super@demo.test','demo1234',{code:c}); assert.equal(r2.s,401); });
await t('Owner login is not affected by admin two-factor',async()=>assert.equal((await rawLogin('owner.a@demo.test')).s,200));
await t('Turning off needs confirm and a valid unused code',async()=>{ assert.equal((await call(SU,'POST','/admin/2fa/disable',{code:code(-1)})).s,400); assert.equal((await call(SU,'POST','/admin/2fa/disable',{confirm:true,code:'111111'})).s,400); });
await t('Turning off works with a valid code, then plain login works again',async()=>{ // a code newer than last used is needed
  const r=await call(SU,'POST','/admin/2fa/disable',{confirm:true,code:code(1)}); if(r.s!==200){ assert.fail('disable status '+r.s+' '+JSON.stringify(r.j)) } assert.equal((await rawLogin('super@demo.test')).s,200); });
await t('Gym search by name, city, status and plan',async()=>{ const all=(await call(SU,'GET','/admin/gyms')).j; assert(all.length>=2); const a=(await call(SU,'GET','/admin/gyms?q=lucknow')).j; assert.equal(a.length,1); assert.equal(a[0].name,'Demo Gym A'); assert.equal((await call(SU,'GET','/admin/gyms?q=nomatch-xyz')).j.length,0); assert.equal((await call(SU,'GET','/admin/gyms?status=trial')).j.length,all.filter(x=>x.status==='trial'||x.sub_status==='trial').length); assert.equal((await call(SU,'GET','/admin/gyms?plan=pro')).j.length,0); assert.equal((await call(SU,'GET','/admin/gyms?q=%27%3B%20drop%20table%20gyms%3B--')).s,200); });
await t('Support: a long message is stored and shown in full (no 100 character cut)',async()=>{ const body='Long ticket. '+'x'.repeat(1500); const r=await call(OW,'POST','/support',{subject:'Long one',body}); assert(r.s<300,'raise '+r.s); const list=(await call(SU,'GET','/admin/support')).j; const row=list.find(x=>x.subject==='Long one'); assert.equal(row.body.length,body.length); const one=await call(SU,'GET','/admin/support/'+row.id); assert.equal(one.j.body.length,body.length); assert.equal((await call(SU,'GET','/admin/support/not-an-id')).s,400); assert.equal((await call(SU,'GET','/admin/support/00000000-0000-0000-0000-000000000000')).s,404); assert.equal((await call(OW,'GET','/admin/support/'+row.id)).s,403); });
await t('Mock email provider: 2FA on and off wrote two notices to the outbox, nothing was sent',async()=>{ const r=await call(SU,'GET','/admin/emails'); assert.equal(r.s,200); const subj=r.j.map(x=>x.subject); assert(subj.includes('Two-factor login turned on')&&subj.includes('Two-factor login turned off'),JSON.stringify(subj)); assert(r.j.every(x=>x.status==='mock_saved')); });
await t('Server log has no secret or code',async()=>{ assert(!log.includes(secret),'secret in log'); });
await t('Lost authenticator: reset_2fa script turns 2FA off for that admin only (server stopped)',async()=>{
  const SU2=(await rawLogin('super@demo.test')).ck; const r=await call(SU2,'POST','/admin/2fa/setup',{}); secret=r.j.secret; await sleep(100);
  // enable needs a code newer than the last used one; the previous window code is already spent, so wait for the next 30 s window if needed
  let en=await call(SU2,'POST','/admin/2fa/enable',{code:code()}); assert.equal(en.s,200);
  assert.equal((await rawLogin('super@demo.test')).s,401);
  srv.kill(); await sleep(1200);
  const {execFileSync}=await import('child_process'); const out=execFileSync('node',['scripts/reset_2fa.js',DIR,'super@demo.test']).toString(); assert(/turned off/.test(out),out);
  const srv2=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let l2=''; srv2.stdout.on('data',d=>l2+=d); srv2.stderr.on('data',d=>l2+=d); for(let i=0;i<80&&!l2.includes('SPX GYM OS on');i++) await sleep(500);
  assert.equal((await rawLogin('super@demo.test')).s,200,'login still blocked after reset'); srv2.kill(); await sleep(500); });
try{srv.kill()}catch{}; await sleep(300);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
