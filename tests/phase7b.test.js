import {spawn,execSync} from 'child_process'; import assert from 'assert'; import fs from 'fs'; import path from 'path';
const DIR='/tmp/spx-p7b-'+Date.now(); const DIR2=DIR+'-restored';
const H={'x-requested-with':'spx','content-type':'application/json'};
let log='',srv,BASE; const start=async(dir,port)=>{ log=''; BASE='http://127.0.0.1:'+port; srv=spawn('node',['server.js'],{env:{...process.env,PORT:port,DATA_DIR:dir,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d); for(let i=0;i<80&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500)); assert(log.includes('SPX GYM OS on'),'server did not start: '+log.slice(-300)); };
const stop=()=>new Promise(r=>{ srv.on('exit',r); srv.kill(); });
async function login(email){ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email,password:'demo1234'})}); assert(r.ok,'login '+email); return r.headers.get('set-cookie').split(';')[0]; }
const call=async(ck,m,p,b)=>{ const r=await fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:ck},body:b&&m!=='GET'?JSON.stringify(b):undefined}); let j={}; try{j=await r.json()}catch{} return {s:r.status,j}; };
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
await start(DIR,8113);
let A=await login('owner.a@demo.test'), SU=await login('super@demo.test'), SA=await login('staff.a@demo.test');
await t('Error monitoring: a crash returns a safe message and is recorded without email or long numbers',async()=>{ const r=await call(A,'GET','/_test/boom'); assert.equal(r.s,500); assert(!/boom|jane|9876/.test(JSON.stringify(r.j)),'leak to user'); const h=(await call(SU,'GET','/admin/health')).j; assert(h.errors_24h>=1); const e=h.recent_errors[0]; assert.equal(e.kind,'http_500'); assert(/\[email\]/.test(e.message)&&/\[number\]/.test(e.message)&&!/jane@|9876543210/.test(e.message),e.message); });
await t('Owner and staff cannot read platform health or make backups',async()=>{ for(const ck of [A,SA]){ assert.equal((await call(ck,'GET','/admin/health')).s,403); assert.equal((await call(ck,'POST','/admin/backup',{confirm:true})).s,403); } });
await t('Backup needs confirmation',async()=>assert.equal((await call(SU,'POST','/admin/backup',{})).s,400));
// data for the drill
const plan=(await call(A,'GET','/plans')).j[0]; for(let i=0;i<20;i++) await call(A,'POST','/members',{full_name:'Drill '+i,whatsapp_number:'+9197'+String(7000000+i),plan_id:plan.id,payment_status:'paid',payment_method:'cash'});
const m0=(await call(A,'GET','/members')).j; await call(A,'PATCH','/members/'+m0[0].id,{custom_monthly_fee:1111});
const before={members:m0.length,pay:(await call(A,'GET','/payments')).j.length,audit:(await call(A,'GET','/audit')).j.length};
let bk;
await t('Backup runs from Super Admin, file has checksum and is private (0600)',async()=>{ const r=await call(SU,'POST','/admin/backup',{confirm:true}); assert.equal(r.s,200,JSON.stringify(r.j)); bk=r.j; const f=path.join(DIR,'backups',bk.file); assert(fs.existsSync(f)); assert.equal((fs.statSync(f).mode&0o777),0o600); fs.copyFileSync(f,'/tmp/drill-backup.tgz'); fs.writeFileSync('/tmp/drill-backup.tgz.sha256',bk.sha256+'  drill-backup.tgz\n'); });
await stop();
fs.rmSync(path.join(DIR,'pg'),{recursive:true,force:true}); // the disaster: database folder gone
await t('Restore refuses a damaged backup (checksum)',async()=>{ const b=fs.readFileSync('/tmp/drill-backup.tgz'); b[100]^=0xff; fs.writeFileSync('/tmp/drill-bad.tgz',b); fs.copyFileSync('/tmp/drill-backup.tgz.sha256','/tmp/drill-bad.tgz.sha256'); let failed=false; try{ execSync(`node scripts/restore.js /tmp/drill-bad.tgz ${DIR2}-bad`,{stdio:'pipe'}); }catch(e){ failed=/Checksum does not match/.test(String(e.stderr)); } assert(failed); });
await t('Restore into a new folder succeeds and refuses to overwrite an existing database',async()=>{ const out=execSync(`node scripts/restore.js /tmp/drill-backup.tgz ${DIR2}`,{stdio:'pipe'}).toString(); assert(/Checksum OK/.test(out)&&/Restored: gyms=/.test(out),out); fs.copyFileSync(path.join(DIR,'session.secret'),path.join(DIR2,'session.secret')); let refused=false; try{ execSync(`node scripts/restore.js /tmp/drill-backup.tgz ${DIR2}`,{stdio:'pipe'}); }catch(e){ refused=/Refusing/.test(String(e.stderr)); } assert(refused); });
await start(DIR2,8114);
await t('Restored system: same members, payments, audit log; owner can log in; custom fee kept',async()=>{ A=await login('owner.a@demo.test'); const m=(await call(A,'GET','/members')).j; assert.equal(m.length,before.members); assert.equal((await call(A,'GET','/payments')).j.length,before.pay); assert(( await call(A,'GET','/audit')).j.length>=before.audit); const d=(await call(A,'GET','/members/'+m0[0].id)).j.member; assert.equal(d.custom_monthly_fee_paise,111100); });
await t('Restored system accepts new data',async()=>{ const r=await call(A,'POST','/members',{full_name:'After Restore',whatsapp_number:'+919855500001',plan_id:plan.id}); assert.equal(r.s,200,JSON.stringify(r.j)); });
if(fail) console.log(log.slice(-1200)); await stop(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
