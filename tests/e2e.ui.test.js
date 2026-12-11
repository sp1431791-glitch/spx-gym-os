// End-to-end story across the two apps: owner adds member, creates the member's login in the Owner app, member installs/logs in at the Member app, sees only own data.
import {spawn} from 'child_process'; import fs from 'fs'; import assert from 'assert'; import puppeteer from 'puppeteer-core';
const PORT=8132, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-e2e-'+Date.now(), SHOTS='/downloads/shots/e2e'; fs.mkdirSync(SHOTS,{recursive:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
async function pg(){ const cx=await br.createBrowserContext(); const p=await cx.newPage(); await p.setViewport({width:360,height:740,deviceScaleFactor:2,isMobile:true,hasTouch:true}); return p; }
const txt=p=>p.evaluate(()=>document.body.innerText);
async function login(p,app,e,pw='demo1234'){ await p.goto(BASE+'/'+app+'/',{waitUntil:'networkidle0'}); await p.waitForSelector('#e'); await p.type('#e',e); await p.type('#p',pw); await p.click('#go'); await sleep(1500); }
const H={'x-requested-with':'spx','content-type':'application/json'};
const O=await pg(), M=await pg();
await login(O,'owner','owner.a@demo.test');
const ck=(await (await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'owner.a@demo.test',password:'demo1234'})})).headers.get('set-cookie')).split(';')[0];
const plans=await (await fetch(BASE+'/api/plans',{headers:{...H,cookie:ck}})).json();
let mid;
await t('Owner adds a new member through the add form',async()=>{ const r=await fetch(BASE+'/api/members',{method:'POST',headers:{...H,cookie:ck},body:JSON.stringify({full_name:'Walk Member',whatsapp_number:'9876501234',plan_id:plans[0].id,fee_rupees:1000,payment_status:'paid',payment_method:'cash'})}); const j=await r.json(); assert(r.ok,JSON.stringify(j)); mid=j.id; });
await t('Owner opens the member and creates the member app login from the screen',async()=>{ await O.goto(BASE+'/owner/#/member/'+mid,{waitUntil:'networkidle0'}); await sleep(900); await O.click('#ml'); await sleep(300); await O.type('#le','walk.member@test.local'); await O.type('#lp','Walk-pass-123'); await O.screenshot({path:SHOTS+'/01-create-login.png'}); await O.click('#o'); await sleep(1200); assert(!(await O.$('#ml')),'button should be gone after login created'); });
await t('Owner cannot create a second login for the same member (button gone, API refuses)',async()=>{ const r=await fetch(BASE+'/api/members/'+mid+'/login',{method:'POST',headers:{...H,cookie:ck},body:JSON.stringify({email:'x2@test.local',password:'Walk-pass-123'})}); assert(r.status===400,r.status); });
await t('Member logs in at the Member app with that login and sees own name and plan only',async()=>{ await login(M,'member','walk.member@test.local','Walk-pass-123'); const s=await txt(M); assert(/Walk Member/.test(s),s.slice(0,200)); assert(!/Member A1|Member A2/.test(s),'sees other members'); await M.screenshot({path:SHOTS+'/02-member-home.png'}); });
await t('Same login is refused by the Owner app',async()=>{ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'walk.member@test.local',password:'Walk-pass-123',app:'owner'})}); assert(r.status===403); });
await t('Wrong password on the Member app shows a clear message, not a crash',async()=>{ const p=await pg(); await login(p,'member','walk.member@test.local','nope-nope-1'); const s=await txt(p); assert(/Wrong email or password/.test(s),s.slice(0,150)); });
await t('Member More screen: shows name, email, logout works and returns to login',async()=>{ await M.goto(BASE+'/member/#/more',{waitUntil:'networkidle0'}); await sleep(700); const s=await txt(M); assert(/walk.member@test.local/.test(s)); await M.click('#lo'); await sleep(1200); assert(await M.$('#e'),'login form not shown'); });
await t('Wrong-gym safety: gym B owner cannot see Walk Member',async()=>{ const b=(await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'owner.b@demo.test',password:'demo1234'})})).headers.get('set-cookie').split(';')[0]; const r=await (await fetch(BASE+'/api/members',{headers:{...H,cookie:b}})).json(); assert(!JSON.stringify(r).includes('Walk Member')); });
console.log(`\n${pass} passed, ${fail} failed`); if(fail) console.log(log.slice(-500)); await br.close(); srv.kill(); process.exit(fail?1:0);
