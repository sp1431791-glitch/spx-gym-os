import {spawn} from 'child_process'; import fs from 'fs'; import assert from 'assert'; import puppeteer from 'puppeteer-core';
const PORT=8103, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-p6u-'+Date.now(), SHOTS='/downloads/shots/p6'; fs.mkdirSync(SHOTS,{recursive:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789',WF_BACKOFF_MS:'1'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const H={'x-requested-with':'spx','content-type':'application/json'};
const login=async e=>{ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:e,password:'demo1234'})}); return r.headers.get('set-cookie').split(';')[0].slice(4); };
const call=(ck,m,p,b)=>fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:'spx='+ck},body:b?JSON.stringify(b):undefined}).then(r=>r.json());
const A=await login('owner.a@demo.test');
await call(A,'PUT','/gym',{name:'Demo Gym A',address:'Test address',lat:26.8467,lng:80.9462,geofence_radius_m:100});
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++; try{ console.log('   DOM:',(await owner.evaluate(()=>location.href+' | '+document.body.innerText)).replace(/\n/g,' / ').slice(0,250)) }catch{} } };
const ctxs=[];
async function page(ck){ const cx=await br.createBrowserContext(); ctxs.push(cx); const pg=await cx.newPage(); pg.cx=cx; await pg.setViewport({width:360,height:740,deviceScaleFactor:2,isMobile:true,hasTouch:true}); await pg.setCookie({name:'spx',value:ck,url:BASE}); return pg; }
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const shot=async(pg,n)=>{ await sleep(600); await pg.screenshot({path:`${SHOTS}/${n}.png`}); const w=await pg.evaluate(()=>document.documentElement.scrollWidth); if(w>360) throw new Error(`overflow ${w}px on ${n}`); };
const jc=(pg,sel)=>pg.evaluate(x=>document.querySelector(x).click(),sel);

const SU=await login('super@demo.test');
const gyms=await call(SU,'GET','/admin/gyms'); const gA=gyms.find(g=>g.name==='Demo Gym A');
await call(A,'POST','/support',{subject:'Report not loading',body:'The monthly report does not open on my phone'});
await call(SU,'POST',`/admin/gyms/${gA.id}/invoice`);
const adm=await page(SU), own=await page(A);
await t('Super admin sees admin area (gyms, plans, support, health) at 360px',async()=>{ await adm.goto(BASE+'/'); await adm.waitForSelector('[data-su]',{timeout:20000}); await shot(adm,'01-admin-gyms'); await adm.evaluate(()=>document.querySelector('[data-pp]').scrollIntoView({block:'center'})); await shot(adm,'02-admin-plans'); await adm.evaluate(()=>document.querySelector('#ts').scrollIntoView({block:'center'})); await shot(adm,'03-admin-health-settings'); });
await t('Suspend dialog asks reason; suspending blocks the owner screen with a clear message',async()=>{ await adm.evaluate(()=>window.scrollTo(0,0)); await adm.evaluate(id=>document.querySelector('[data-su="'+id+'"]').click(),gA.id); await adm.waitForSelector('.modal'); await adm.evaluate(()=>{document.querySelector('.modal #rn').value='Test suspension'}); await shot(adm,'04-suspend-dialog'); await jc(adm,'.modal #o'); await sleep(800); await own.goto(BASE+'/#/members'); await own.waitForFunction(()=>/suspended/i.test(document.body.innerText),{timeout:15000}); await shot(own,'05-owner-blocked'); });
await t('Reactivate restores owner screen; owner More page shows plan, invoice and support button',async()=>{ await adm.evaluate(()=>window.scrollTo(0,0)); await adm.waitForSelector('[data-re="'+gA.id+'"]',{timeout:10000}); await adm.evaluate(id=>document.querySelector('[data-re="'+id+'"]').click(),gA.id); await adm.waitForSelector('.modal'); await jc(adm,'.modal #o'); await sleep(800); await own.goto(BASE+'/?r='+Date.now()+'#/more'); await own.waitForSelector('#sp',{timeout:20000}); await shot(own,'06-owner-plan'); });
await br.close(); if(fail) console.log(log.slice(-800)); srv.kill(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
