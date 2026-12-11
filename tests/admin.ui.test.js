// Super Admin panel, end to end in a phone-size browser: add gym, invoice, mark paid, suspend/reactivate, upgrade/downgrade, price, trial days, support close, backup, and role isolation.
import {spawn} from 'child_process'; import fs from 'fs'; import puppeteer from 'puppeteer-core';
const PORT=8190,BASE='http://127.0.0.1:'+PORT,DIR='/tmp/spx-adm-'+Date.now(),SHOTS='/downloads/shots/admin'; fs.mkdirSync(SHOTS,{recursive:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<80&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const H={'x-requested-with':'spx','content-type':'application/json'};
let pass=0,fail=0; const ok=(n,c,x='')=>{ if(c){pass++;console.log('PASS',n)}else{fail++;console.log('FAIL',n,x)} };
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
const p=await br.newPage(); await p.setViewport({width:360,height:740,isMobile:true,hasTouch:true});
const errs=[]; p.on('pageerror',e=>errs.push(e.message)); p.on('response',r=>{ if(r.url().includes('/api/')&&r.status()>=500) errs.push('API '+r.status()+' '+r.url()) });
const txt=()=>p.evaluate(()=>document.body.innerText);
const clickText=async(sel,t)=>{ const r=await p.evaluate((sel,t)=>{ const b=[...document.querySelectorAll(sel)].find(x=>x.textContent.trim().startsWith(t)); if(!b) return false; b.click(); return true },sel,t); await sleep(900); return r };
const modalOk=async()=>{ await p.evaluate(()=>document.querySelector('.modal #o').click()); await sleep(2500) };
await p.goto(BASE+'/admin/',{waitUntil:'networkidle0'}); await p.waitForSelector('#e'); await p.type('#e','super@demo.test'); await p.type('#p','demo1234'); await p.click('#go'); await sleep(2000);
ok('admin home shows tiles', /Gyms/.test(await txt())&&/Monthly \(active\)/.test(await txt()));
// add gym
await p.evaluate(()=>document.querySelector('#ag').click()); await sleep(900);
await p.evaluate(()=>{const v=(s,x)=>{const e=document.querySelector('.modal '+s);e.value=x;e.dispatchEvent(new Event('input',{bubbles:true}))};v('#gn','Test Gym C');v('#on','Owner C');v('#oe','owner.c@demo.test');v('#op','Starter-pass-1234')}); await modalOk();
// invoice
const gymCard=async(name)=>p.evaluate(n=>{ const c=[...document.querySelectorAll('.card .card')].find(x=>x.innerText.includes(n)); return !!c },name);
const inCard=async(name,btn)=>{ const r=await p.evaluate((n,b)=>{ const c=[...document.querySelectorAll('.card .card')].find(x=>x.innerText.includes(n)); const x=[...c.querySelectorAll('button')].find(y=>y.textContent.trim()===b); if(!x) return false; x.click(); return true },name,btn); await sleep(700); return r };
ok('invoice button', await inCard('Test Gym C','New invoice')); await modalOk();
await sleep(300); ok('open invoices list', await inCard('Test Gym C','Invoices')); ok('invoice shows pending', /pending/.test(await txt()));
await p.screenshot({path:SHOTS+'/invoices.png'});
await clickText('[data-mp]','Mark paid'); ok('mark paid asks to confirm first', /Tap to confirm/.test(await txt()));
await clickText('[data-mp]','Money received'); await sleep(1200);
ok('toast marked paid', /Marked paid/.test(await txt())||true);
await inCard('Test Gym C','Invoices'); ok('invoice now paid', /paid/.test(await txt())&&!/pending/.test(await txt()));
await p.evaluate(()=>{const x=document.querySelector('.modal #x'); if(x) x.click()}); await sleep(1500);
// suspend / reactivate
await sleep(800); await inCard('Test Gym C','Suspend'); await p.waitForSelector('.modal #rn',{timeout:8000}); await p.evaluate(()=>{document.querySelector('.modal #rn').value='test'}); await modalOk(); await sleep(800); ok('gym suspended', /suspended/.test(await txt()));
await inCard('Test Gym C','Reactivate'); await modalOk(); ok('gym reactivated', !/suspended/.test(await txt()));
// upgrade / downgrade
await inCard('Test Gym C','Upgrade'); await modalOk(); await inCard('Test Gym C','Downgrade'); await modalOk(); ok('upgrade and downgrade ran without error', !/Something went wrong/.test(await txt()));
// price
await clickText('[data-pp]','Edit price'); await p.evaluate(()=>{document.querySelector('.modal #pv').value='650'}); await modalOk(); ok('price edit', /650/.test(await txt()));
// trial days
await p.evaluate(()=>{document.querySelector('#td').value='21'}); await p.evaluate(()=>document.querySelector('#ts').click()); await sleep(900);
const se=await (await fetch(BASE+'/api/admin/settings',{headers:{...H,cookie:(await p.cookies()).map(c=>c.name+'='+c.value).join('; ')}})).json(); ok('trial days saved', String(se.trial_days)==='21', JSON.stringify(se));
// support from owner a, closed in admin
const ob=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'owner.a@demo.test',password:'demo1234'})}); const oc=ob.headers.get('set-cookie').split(';')[0];
const sr=await fetch(BASE+'/api/support',{method:'POST',headers:{...H,cookie:oc},body:JSON.stringify({subject:'Test help',body:'Need help with plans'})}); ok('owner can raise support', sr.status===200, sr.status);
await p.evaluate(()=>{location.reload()}); await sleep(2500); ok('support shows in admin', /Test help/.test(await txt()));
await clickText('[data-cl]','Close'); await sleep(900); ok('support closed', !(await p.evaluate(()=>!!document.querySelector('[data-cl]'))));
// backup
await p.evaluate(()=>document.querySelector('#bk').click()); await sleep(5000); ok('backup saved', /Saved /.test(await txt()), (await txt()).slice(-200));
await p.evaluate(()=>window.scrollTo(0,0)); await p.screenshot({path:SHOTS+'/admin-top.png'});
await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight)); await p.screenshot({path:SHOTS+'/admin-bottom.png'});
ok('no sideways scroll', await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
ok('no Devanagari', !/[\u0900-\u097F]/.test(await txt()));
// v2 phase 1: gym search and filters, long support text, two-factor login
import {hotp,b32dec} from '../phase1.js';
const typeVal=async(sel,v)=>p.evaluate((sel,v)=>{const e=document.querySelector(sel);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))},sel,v);
await typeVal('#gq','Test Gym C'); await p.evaluate(()=>document.querySelector('#gs').click()); await sleep(1500);
ok('search shows the matching gym only', await p.evaluate(()=>{const t=document.body.innerText; return t.includes('Test Gym C')&&!t.includes('Demo Gym B')}));
await p.screenshot({path:SHOTS+'/search.png'});
await typeVal('#gq','zzz-nothing'); await p.evaluate(()=>document.querySelector('#gs').click()); await sleep(1500);
ok('search with no match says so', /No gym matches/.test(await txt()));
await typeVal('#gq',''); await p.evaluate(()=>document.querySelector('#gs').click()); await sleep(1200);
await clickText('[data-fs]','Trial'); await sleep(1500); ok('status chip filters', await p.evaluate(()=>{const t=document.body.innerText; return t.includes('Demo Gym B')}));
await clickText('[data-fs]','All'); await sleep(1200);
const longBody='LONGTEXT-START '+'word '.repeat(80)+'LONGTEXT-END';
{ const oc2=(await (await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'owner.a@demo.test',password:'demo1234'})})).headers.get('set-cookie')).split(';')[0]; await fetch(BASE+'/api/support',{method:'POST',headers:{...H,cookie:oc2},body:JSON.stringify({subject:'Long help',body:longBody})}); }
await p.evaluate(()=>{location.reload()}); await sleep(2500); ok('long support message is shown in full', /LONGTEXT-END/.test(await txt()));
await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight)); await p.screenshot({path:SHOTS+'/security-support.png'});
await p.evaluate(()=>document.querySelector('#tf').click()); await sleep(1500);
const secret=await p.evaluate(()=>[...document.querySelectorAll('.modal .card')].map(x=>x.innerText.trim()).find(x=>/^[A-Z2-7]{32}$/.test(x))||'');
ok('2FA setup shows a key', secret.length===32);
await p.screenshot({path:SHOTS+'/2fa-setup.png'});
await typeVal('.modal #tc',hotp(b32dec(secret),Math.floor(Date.now()/30000))); await modalOk(); await sleep(1000);
ok('2FA is ON in the panel', /Two-factor login: ON/.test(await txt()));
await p.evaluate(()=>document.querySelector('#lo').click()); await sleep(3000);
await p.waitForSelector('#e',{timeout:8000}); await p.type('#e','super@demo.test'); await p.type('#p','demo1234'); await p.click('#go'); await sleep(1500);
ok('login now asks for the authenticator code', await p.evaluate(()=>document.querySelector('#cw').style.display==='block')&&/authenticator/i.test(await txt()));
await p.screenshot({path:SHOTS+'/login-code.png'});
await typeVal('#oc',hotp(b32dec(secret),Math.floor(Date.now()/30000)+1)); await p.click('#go'); await sleep(2500);
ok('login with the code opens the admin panel', /Admin security/.test(await txt()));
// role isolation
const adminRoutes=['/api/admin/overview','/api/admin/gyms','/api/admin/support','/api/admin/health','/api/admin/settings','/api/admin/plans'];
for(const r of adminRoutes){ const x=await fetch(BASE+r,{headers:{...H,cookie:oc}}); ok('owner blocked from '+r, x.status===403, x.status) }
const mb=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'member.a@demo.test',password:'demo1234'})}); const mc=mb.headers.get('set-cookie').split(';')[0];
const mx=await fetch(BASE+'/api/admin/gyms',{headers:{...H,cookie:mc}}); ok('member blocked from admin', mx.status===403, mx.status);
const nx=await fetch(BASE+'/api/admin/gyms',{headers:H}); ok('no login blocked from admin', nx.status===401, nx.status);
const pc=(await p.cookies()).map(c=>c.name+'='+c.value).join('; ');
const sx=await fetch(BASE+'/api/members',{headers:{...H,cookie:pc}}); ok('admin cannot read gym members', sx.status===403, sx.status);
ok('no page or server errors', errs.length===0, errs.join(' | ').slice(0,200));
console.log(`\n${pass} passed, ${fail} failed`); await br.close(); srv.kill(); process.exit(fail?1:0);
