import {spawn} from 'child_process'; import fs from 'fs'; import assert from 'assert'; import puppeteer from 'puppeteer-core';
const PORT=8104, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-nd-'+Date.now(), SHOTS='/downloads/shots/nd'; fs.mkdirSync(SHOTS,{recursive:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789',WF_BACKOFF_MS:'1'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const H={'x-requested-with':'spx','content-type':'application/json'};
const login=async e=>{ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:e,password:'demo1234'})}); return r.headers.get('set-cookie').split(';')[0].slice(4); };
const call=(ck,m,p,b)=>fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:'spx='+ck},body:b?JSON.stringify(b):undefined}).then(r=>r.json());
const A=await login('owner.a@demo.test'), M=await login('member.a@demo.test'), SU=await login('super@demo.test'), ST=await login('staff.a@demo.test'); const SECRET='whsec_TEST_ONLY';
await call(A,'PUT','/gym',{name:'Demo Gym A',address:'Test address',lat:26.8467,lng:80.9462,geofence_radius_m:100});
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++; try{ console.log('   DOM:',(await owner.evaluate(()=>location.href+' | '+document.body.innerText)).replace(/\n/g,' / ').slice(0,250)) }catch{} } };
const ctxs=[];
async function page(ck){ const cx=await br.createBrowserContext(); ctxs.push(cx); const pg=await cx.newPage(); pg.cx=cx; await pg.setViewport({width:360,height:740,deviceScaleFactor:2,isMobile:true,hasTouch:true}); await pg.setCookie({name:'spx',value:ck,url:BASE}); return pg; }
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const shot=async(pg,n)=>{ await sleep(600); await pg.screenshot({path:`${SHOTS}/${n}.png`}); const w=await pg.evaluate(()=>document.documentElement.scrollWidth); if(w>360) throw new Error(`overflow ${w}px on ${n}`); };
const jc=(pg,sel)=>pg.evaluate(x=>document.querySelector(x).click(),sel);

const DEV=/[\u0900-\u097F]/;
const scan=async(pg,name)=>{ const r=await pg.evaluate(()=>{ const out=[document.body.innerText]; document.querySelectorAll('input,textarea').forEach(e=>{out.push(e.placeholder||'',e.value||'')}); document.querySelectorAll('option').forEach(o=>out.push(o.textContent)); document.querySelectorAll('[aria-label],[title]').forEach(e=>out.push(e.getAttribute('aria-label')||'',e.title||'')); return out.join('\n') }); const m=r.match(/.{0,30}[\u0900-\u097F]+.{0,30}/); if(m) throw new Error(name+' shows Devanagari: '+m[0]); };
const owner=await page(A), mem=await page(M), sup=await page(SU), stf=await page(ST);
const ms=await call(A,'GET','/members'); await call(A,'POST','/whatsapp/simulate',{member_id:ms[0].id,text:'आज छुट्टी है'}); // member text itself is data
for(const lang of ['en','hi']){
 for(const [pg,hash,who] of [[owner,'home','owner'],[owner,'members','owner'],[owner,'plans','owner'],[owner,'alerts','owner'],[owner,'more','owner'],[owner,'attendance','owner'],[owner,'payments','owner'],[owner,'agent','owner'],[owner,'add','owner'],[owner,'onboarding','owner'],[stf,'home','staff'],[mem,'home','member'],[mem,'more','member'],[sup,'home','super admin']]){
  await t(`${lang}: ${who} ${hash} has no Devanagari text`,async()=>{ await pg.goto(BASE+'/?l='+Date.now()+'#/'+hash); await sleep(1200); const cur=await pg.evaluate(()=>localStorage.getItem('spxLang')||''); if(lang==='hi'&&await pg.$('#lg')){ await pg.evaluate(()=>{ if(!/English/.test(document.querySelector('#lg').textContent)) document.querySelector('#lg').click() }); await sleep(800) } await scan(pg,`${lang}/${who}/${hash}`); });
 }
}
await t('Voice sheet (both languages) has no Devanagari',async()=>{ await owner.goto(BASE+'/#/home'); await owner.waitForSelector('#mic'); await jc(owner,'#mic'); await owner.waitForSelector('#vs'); await scan(owner,'voice sheet'); });
await t('Login and signup screens have no Devanagari',async()=>{ const p=await br.newPage(); await p.goto(BASE+'/'); await sleep(1000); await scan(p,'login'); await p.goto(BASE+'/#/signup'); await sleep(800); await scan(p,'signup'); });
await br.close(); if(fail) console.log(log.slice(-800)); srv.kill(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
