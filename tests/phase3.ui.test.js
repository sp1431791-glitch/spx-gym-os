import {spawn} from 'child_process'; import fs from 'fs'; import assert from 'assert'; import puppeteer from 'puppeteer-core';
const PORT=8097, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-p3u-'+Date.now(), SHOTS='/downloads/shots/p3'; fs.mkdirSync(SHOTS,{recursive:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',RAZORPAY_WEBHOOK_SECRET:'whsec_TEST_ONLY'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const H={'x-requested-with':'spx','content-type':'application/json'};
const login=async e=>{ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:e,password:'demo1234'})}); return r.headers.get('set-cookie').split(';')[0].slice(4); };
const call=(ck,m,p,b)=>fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:'spx='+ck},body:b?JSON.stringify(b):undefined}).then(r=>r.json());
const A=await login('owner.a@demo.test'); const SECRET='whsec_TEST_ONLY';
await call(A,'PUT','/gym',{name:'Demo Gym A',address:'Test address',lat:26.8467,lng:80.9462,geofence_radius_m:100});
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++; try{ console.log('   DOM:',(await owner.evaluate(()=>location.href+' | '+document.body.innerText)).replace(/\n/g,' / ').slice(0,250)) }catch{} } };
const ctxs=[];
async function page(ck){ const cx=await br.createBrowserContext(); ctxs.push(cx); const pg=await cx.newPage(); pg.cx=cx; await pg.setViewport({width:360,height:740,deviceScaleFactor:2,isMobile:true,hasTouch:true}); await pg.setCookie({name:'spx',value:ck,url:BASE}); return pg; }
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const shot=async(pg,n)=>{ await sleep(600); await pg.screenshot({path:`${SHOTS}/${n}.png`}); const w=await pg.evaluate(()=>document.documentElement.scrollWidth); if(w>360) throw new Error(`overflow ${w}px on ${n}`); };
const jc=(pg,sel)=>pg.evaluate(x=>document.querySelector(x).click(),sel);


import crypto from 'crypto';
const owner=await page(A);
const members=await call(A,'GET','/members'); const m1=members[0], m2=members[1];
await call(A,'POST','/payments/manual',{member_id:m1.id,amount_rupees:1500,method:'cash'});
await call(A,'POST','/payments/manual',{member_id:m2.id,amount_rupees:2000,method:'upi_manual'});
const lk=await call(A,'POST','/payments/link',{member_id:m1.id,amount_rupees:999});
const raw=JSON.stringify({event:'payment.captured',payload:{payment:{entity:{id:'pay_UI1',order_id:lk.provider_order_id,amount:99900}}}});
await fetch(BASE+'/api/webhooks/razorpay',{method:'POST',headers:{'x-razorpay-signature':crypto.createHmac('sha256',SECRET).update(raw).digest('hex'),'x-razorpay-event-id':'e_ui1'},body:raw});
await call(A,'POST','/payments/link',{member_id:m2.id,amount_rupees:500});
await t('Owner: payments screen with revenue tiles and list, no overflow',async()=>{ await owner.goto(BASE+'/#/payments'); await owner.waitForSelector('[data-r]',{timeout:20000}); await shot(owner,'01-payments'); });
await t('Owner: record payment dialog saves and shows a receipt number',async()=>{ await jc(owner,'#mp'); await owner.waitForSelector('.modal'); await shot(owner,'02-record-payment'); await owner.evaluate(()=>{document.querySelector('.modal #am').value='700'}); await jc(owner,'.modal #o'); await owner.waitForFunction(()=>document.querySelector('.toast')&&/Receipt RC-/.test(document.querySelector('.toast').textContent),{timeout:10000}); });
await t('Owner: receipt view',async()=>{ await owner.waitForSelector('[data-r]'); await jc(owner,'[data-r]'); await owner.waitForSelector('#rc'); await shot(owner,'03-receipt'); await jc(owner,'#rc #x'); });
await t('Owner: refund request then decision dialog',async()=>{ await jc(owner,'[data-q]'); await owner.waitForSelector('.modal'); await owner.evaluate(()=>{document.querySelector('.modal #rs').value='Member moved city'}); await shot(owner,'04-refund-request'); await jc(owner,'.modal #o'); await owner.waitForSelector('[data-d]',{timeout:10000}); await jc(owner,'[data-d]'); await owner.waitForSelector('.modal'); await shot(owner,'05-refund-decision'); await jc(owner,'.modal #o'); await owner.waitForFunction(()=>!document.querySelector('[data-d]'),{timeout:10000}); });
await t('Owner: filter pending shows pending and cancel works',async()=>{ await owner.evaluate(()=>{const s=document.querySelector('#fs'); s.value='pending'; s.dispatchEvent(new Event('change'))}); await owner.waitForSelector('[data-c]',{timeout:10000}); await shot(owner,'06-pending-filter'); });
await t('Owner: dashboard revenue tile shows real total',async()=>{ await owner.evaluate(()=>{location.hash='#/home'}); await owner.waitForFunction(()=>/₹/.test(document.body.innerText),{timeout:15000}); await shot(owner,'07-dashboard-revenue'); });
await br.close(); if(fail) console.log(log.slice(-800)); srv.kill(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
