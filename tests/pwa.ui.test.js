// PWA basics: service worker registers, the app shell opens with the network OFF, API answers are never cached.
import {spawn} from 'child_process'; import fs from 'fs'; import puppeteer from 'puppeteer-core';
const PORT=8193,BASE='http://127.0.0.1:'+PORT,DIR='/tmp/spx-pwa-'+Date.now();
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<80&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let pass=0,fail=0; const ok=(n,c,x='')=>{ if(c){pass++;console.log('PASS',n)}else{fail++;console.log('FAIL',n,x)} };
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
const p=await br.newPage(); await p.setViewport({width:360,height:740,isMobile:true,hasTouch:true});
await p.goto(BASE+'/owner/',{waitUntil:'networkidle0'}); await p.evaluate(()=>localStorage.setItem('spx_sw','1')); await p.reload({waitUntil:'networkidle0'});
const reg=await p.evaluate(async()=>{ const r=await navigator.serviceWorker.ready; return !!r.active });
ok('service worker is active',reg);
await p.reload({waitUntil:'networkidle0'}); await sleep(1000);
await p.evaluate(async()=>{ await fetch('/api/health') }); 
const keys=await p.evaluate(async()=>{ const out=[]; for(const k of await caches.keys()){ const c=await caches.open(k); for(const r of await c.keys()) out.push(new URL(r.url).pathname) } return out });
ok('shell files are cached',keys.some(x=>x==='/owner/'||x==='/index.html'||x.endsWith('.png')||x.endsWith('.js')),JSON.stringify(keys));
ok('no /api answer is cached',!keys.some(x=>x.startsWith('/api/')),JSON.stringify(keys));
await p.setOfflineMode(true);
let shell=false; try{ await p.reload({waitUntil:'domcontentloaded',timeout:15000}); await sleep(2500); shell=await p.evaluate(()=>!!document.querySelector('#go')||/SPX/.test(document.body.innerText)); }catch(e){ shell=false; }
ok('app opens with the network off (shell from cache)',shell);
const t=await p.evaluate(()=>document.body.innerText); ok('offline screen shows no raw error text',!/undefined|NaN|TypeError/.test(t),t.slice(0,150));
await p.screenshot({path:'/downloads/shots/pwa-offline.png'});
await p.setOfflineMode(false);
await br.close(); srv.kill(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
