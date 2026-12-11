import {spawn} from 'child_process'; import assert from 'assert';
const PORT=8115, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-load-'+Date.now();
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
const H={'x-requested-with':'spx','content-type':'application/json'};
async function login(email,pw='demo1234'){ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email,password:pw})}); assert(r.ok,'login '+email); return r.headers.get('set-cookie').split(';')[0]; }
const call=async(ck,m,p,b)=>{ const r=await fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:ck},body:b&&m!=='GET'?JSON.stringify(b):undefined}); let j={}; try{j=await r.json()}catch{} return {s:r.status,j}; };
const A=await login('owner.a@demo.test'), B=await login('owner.b@demo.test'), SA=await login('staff.a@demo.test'), MA=await login('member.a@demo.test'), SU=await login('super@demo.test');
import fs from 'fs';
const gA=(await call(SU,'GET','/admin/gyms')).j.find(g=>g.name==='Demo Gym A'); {const u=await call(SU,'POST',`/admin/gyms/${gA.id}/subscription`,{action:'upgrade',confirm:true}); assert.equal(u.s,200,JSON.stringify(u.j))};
process.on('uncaughtException',e=>{ console.log('TEST ERR',e.message,'\nSERVER LOG:',log.slice(-1000)); srv.kill(); process.exit(1) });
const plan=(await call(A,'GET','/plans')).j[0]; const N=500;
const pct=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.min(a.length-1,Math.floor(a.length*p))];
const timeit=async(f)=>{ const t0=performance.now(); const r=await f(); return [performance.now()-t0,r]; };
const out=[]; const rec=(name,arr,extra='')=>{ const l=`${name.padEnd(46)} n=${String(arr.length).padStart(4)}  p50=${pct(arr,.5).toFixed(0).padStart(5)} ms  p95=${pct(arr,.95).toFixed(0).padStart(5)} ms  max=${Math.max(...arr).toFixed(0).padStart(5)} ms ${extra}`; out.push(l); console.log(l); };
// create members with 10 parallel workers
const create=[]; let next=0; const t0=performance.now(); const have=(await call(A,'GET','/members')).j.length;
await Promise.all(Array.from({length:10},async()=>{ while(true){ const i=next++; if(i>=N-have) return; const [ms,r]=await timeit(()=>call(A,'POST','/members',{full_name:'Load Member '+i,whatsapp_number:'+9199'+String(1000000+i),plan_id:plan.id,payment_status:i%3?'paid':'pending',payment_method:i%2?'cash':'upi_manual'})); assert.equal(r.s,200,JSON.stringify(r.j)); create.push(ms); } }));
const creating=(performance.now()-t0)/1000;
await t(`Created ${N} members in ${creating.toFixed(1)} s`,async()=>{ assert.equal((await call(A,'GET','/members')).j.length,N); rec('POST /members (10 parallel)',create); });
const members=(await call(A,'GET','/members')).j;
const att=[]; for(let i=0;i<300;i++){ const [ms,r]=await timeit(()=>call(A,'POST','/attendance/manual',{member_id:members[i].id,direction:'in'})); att.push(ms); }
rec('POST /attendance/manual (sequential)',att);
const probes=[['GET /members (500 rows)',()=>call(A,'GET','/members')],['GET /members?q=Load Member 49',()=>call(A,'GET','/members?q=Load%20Member%2049')],['GET /dashboard?range=month',()=>call(A,'GET','/dashboard?range=month')],['GET /payments',()=>call(A,'GET','/payments')],['GET /attendance',()=>call(A,'GET','/attendance')],['GET /reports/revenue (JSON)',()=>call(A,'GET','/reports/revenue?period=monthly')],['GET /reports/new_members (JSON, 500 rows)',()=>call(A,'GET','/reports/new_members?period=monthly')],['GET /members/export.csv',()=>fetch(BASE+'/api/members/export.csv',{headers:{...H,cookie:A}}).then(r=>r.text())],['GET /reports/new_members PDF (500 rows)',()=>fetch(BASE+'/api/reports/new_members?period=monthly&format=pdf',{headers:{cookie:A}}).then(r=>r.arrayBuffer())]];
const results={}; for(const [name,f] of probes){ const a=[]; for(let i=0;i<15;i++) a.push((await timeit(f))[0]); results[name]=a; rec(name,a); }
const conc=[]; await Promise.all(Array.from({length:20},async()=>{ for(let i=0;i<5;i++){ conc.push((await timeit(()=>call(A,'GET','/dashboard?range=month')))[0]); } })); rec('GET /dashboard (20 users in parallel)',conc);
await t('Every read endpoint answers in under 1.5 s (p95) with 500 members',async()=>{ for(const [k,a] of Object.entries(results)) assert(pct(a,.95)<1500,k+' p95='+pct(a,.95)); assert(pct(conc,.95)<2000,'concurrent p95'); });
await t('Correctness holds at 500 members: dashboard totals, CSV rows, report rows',async()=>{ const d=(await call(A,'GET','/dashboard?range=month')).j; assert.equal(d.total_members,500); const csv=await fetch(BASE+'/api/members/export.csv',{headers:{...H,cookie:A}}).then(r=>r.text()); assert.equal(csv.trim().split('\n').length,501); const nm=(await call(A,'GET','/reports/new_members?period=monthly')).j; assert.equal(nm.rows.length,500); });
await t('Gym B still sees none of gym A data',async()=>{ assert((await call(B,'GET','/members')).j.length<5); });
fs.writeFileSync('/tmp/load-result.txt',`SPX GYM OS load test, ${new Date().toISOString()}\n500 members, 300 check-ins, 10 parallel creators, 20 parallel dashboard users.\nServer: Node + PGlite (in-process Postgres) on a small cloud sandbox. Real Postgres in production will differ; re-run on the real server.\n\n`+out.join('\n')+'\n');
if(fail) console.log(log.slice(-1200)); srv.kill(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
