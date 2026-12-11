// A brand-new gym (no data at all) in Hinglish on a slow phone network: empty states must be friendly, nothing undefined, no Devanagari.
import {spawn} from 'child_process'; import fs from 'fs'; import assert from 'assert'; import puppeteer from 'puppeteer-core';
const PORT=8135, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-fresh-'+Date.now(), SHOTS='/downloads/shots/fresh'; fs.mkdirSync(SHOTS,{recursive:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const H={'x-requested-with':'spx','content-type':'application/json'};
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
const sg=await fetch(BASE+'/api/signup',{method:'POST',headers:H,body:JSON.stringify({full_name:'New Owner',gym_name:'New Gym',email:'fresh@owner.test',password:'Fresh-pass-123'})}); console.log('signup',sg.status);
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
const p=await (await br.createBrowserContext()).newPage(); await p.setViewport({width:360,height:740,deviceScaleFactor:2,isMobile:true,hasTouch:true});
const cdp=await p.createCDPSession(); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:400,downloadThroughput:50*1024,uploadThroughput:25*1024});
const txt=()=>p.evaluate(()=>document.body.innerText);
await t('Slow network (400 ms, 50 KB/s): login page appears under 8 s',async()=>{ const t0=Date.now(); await p.goto(BASE+'/owner/',{waitUntil:'domcontentloaded'}); await p.waitForSelector('#e',{timeout:15000}); assert(Date.now()-t0<8000,'took '+(Date.now()-t0)); });
await t('Fresh owner logs in and lands on setup (gym details empty, nothing invented)',async()=>{ await p.type('#e','fresh@owner.test'); await p.type('#p','Fresh-pass-123'); await p.click('#go'); await sleep(5000); await p.screenshot({path:SHOTS+'/01-setup.png'}); const s=await txt(); assert(/Set up your gym/.test(s),s.slice(0,200)); });
await p.evaluate(()=>{ sessionStorage.skipOb='1'; localStorage.setItem('lang','hi') });
for(const [r,name] of [['','home'],['#/members','members'],['#/plans','plans'],['#/alerts','alerts'],['#/more','more'],['#/attendance','attendance'],['#/payments','payments'],['#/agent','agent'],['#/reports','reports']]){
  await t('Empty gym, Hinglish, slow network: '+name+' is friendly and clean',async()=>{ await p.goto(BASE+'/owner/'+r,{waitUntil:'domcontentloaded'}); await sleep(5000); const s=await txt(); await p.screenshot({path:SHOTS+'/'+name+'.png'}); assert(!/undefined|NaN|\[object|Something went wrong/.test(s),'bad text'); assert(!/[\u0900-\u097F]/.test(s),'Devanagari'); assert(s.trim().length>30,'blank'); const sw=await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth); assert(sw<=2,'sideways scroll'); });
}
await t('Hinglish is really on (button says English)',async()=>{ assert(/English/.test(await txt())); });
console.log(`\n${pass} passed, ${fail} failed`); if(fail) console.log(log.slice(-500)); await br.close(); srv.kill(); process.exit(fail?1:0);
