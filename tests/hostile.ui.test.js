// Hostile input: script tags, SQL quotes, huge text, emoji, formula cells, in every text field; screens must show them as plain text and stay up.
import {spawn} from 'child_process'; import fs from 'fs'; import assert from 'assert'; import puppeteer from 'puppeteer-core';
const PORT=8134, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-host-'+Date.now();
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const H={'x-requested-with':'spx','content-type':'application/json'};
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
const ck=(await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'owner.a@demo.test',password:'demo1234'})})).headers.get('set-cookie').split(';')[0];
const call=(m,p,b,c=ck)=>fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:c},body:b?JSON.stringify(b):undefined});
const plans=await (await call('GET','/plans')).json();
const XSS='<img src=x onerror="window.__pwn=1"><script>window.__pwn=1</script>';
let mid;
await t('Hostile member name, notes and emergency contact are stored',async()=>{ const r=await call('POST','/members',{full_name:XSS,whatsapp_number:'9876512345',plan_id:plans[0].id,fee_rupees:500,payment_status:'paid',payment_method:'cash',notes:'=HYPERLINK("http://evil","x")',emergency_contact:'9876500000'}); const j=await r.json(); assert(r.ok,JSON.stringify(j)); mid=j.id; });
await t('Huge text (200 KB) in notes is refused or trimmed, server stays up',async()=>{ const r=await call('PATCH','/members/'+mid,{notes:'A'.repeat(200000)}); assert([400,413].includes(r.status),r.status); assert((await call('GET','/members')).ok); });
await t('Plan with hostile name and negative/huge price refused or safe',async()=>{ let r=await call('POST','/plans',{name:XSS,duration_days:30,price_rupees:-5}); assert(r.status===400,'neg '+r.status); r=await call('POST','/plans',{name:'Big',duration_days:30,price_rupees:99999999999}); assert(r.status===400,'huge '+r.status); r=await call('POST','/plans',{name:'Emoji plan 💪',duration_days:30,price_rupees:100}); assert(r.ok,r.status); });
await t('SQL quote in search box does not break the list',async()=>{ const r=await call('GET',"/members?q="+encodeURIComponent("' OR 1=1;--")); assert(r.ok); const j=await r.json(); assert(j.length<=3,'returned everything: '+j.length); });
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
const cx=await br.createBrowserContext(); const p=await cx.newPage(); await p.setViewport({width:360,height:740,isMobile:true});
await p.goto(BASE+'/owner/',{waitUntil:'networkidle0'}); await p.waitForSelector('#e'); await p.type('#e','owner.a@demo.test'); await p.type('#p','demo1234'); await p.click('#go'); await sleep(1500);
for(const r of ['#/members','#/member/'+mid,'#/edit/'+mid,'#/plans','#/payments','#/attendance','#/reports','#/more','']){ await t('Script text is shown as plain text and not executed on '+(r||'home'),async()=>{ await p.goto(BASE+'/owner/'+r,{waitUntil:'networkidle0'}); await sleep(700); assert(!(await p.evaluate(()=>window.__pwn)),'script ran'); assert(!(await p.$('script:not([src])+img, #v img[src="x"]')),'img injected'); }); }
await t('Hostile name appears as visible text on the member list',async()=>{ await p.goto(BASE+'/owner/#/members',{waitUntil:'networkidle0'}); await sleep(800); assert((await p.evaluate(()=>document.body.innerText)).includes('<img src=x')); });
await t('CSV export neutralises formula cells (= + - @)',async()=>{ const r=await fetch(BASE+'/api/members/export.csv',{headers:{...H,cookie:ck}}); const s=await r.text(); assert(!/(^|,)"?=HYPERLINK/m.test(s),'formula not guarded'); });
await t('Login with hostile email strings is a clean 401 and does not crash',async()=>{ for(const e of ["admin'--",'<script>x</script>','a'.repeat(5000)]){ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:e,password:'x'})}); assert([400,401,429].includes(r.status),r.status); } });
await t('Broken JSON and wrong types answer 400, not 500',async()=>{ let r=await fetch(BASE+'/api/members',{method:'POST',headers:{...H,cookie:ck},body:'{bad'}); assert(r.status===400,r.status); r=await call('POST','/members',{full_name:{a:1},whatsapp_number:[1],plan_id:5}); assert(r.status===400,r.status); r=await call('GET','/members/not-a-uuid'); assert([400,404].includes(r.status),r.status); });
console.log(`\n${pass} passed, ${fail} failed`); if(fail) console.log(log.slice(-700)); await br.close(); srv.kill(); process.exit(fail?1:0);
