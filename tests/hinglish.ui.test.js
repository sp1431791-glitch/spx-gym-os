// Hinglish mode: on every owner/member screen, no English sentences should be left (Roman letters only, no Devanagari).
import {spawn} from 'child_process'; import fs from 'fs'; import puppeteer from 'puppeteer-core';
const PORT=8136, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-hi-'+Date.now();
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const H={'x-requested-with':'spx','content-type':'application/json'};
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-dev-shm-usage']});
const ENG=/\b(the|and|your|you|are|not|yet|no|for|this|with|only|will|can|please|enter|choose)\b/i;
const IGNORE=/\{(name|wf)\}|^(TEST DATABASE|DEMO|SPX|GYM OS|Demo Gym|Owner A|Staff A|Member [AB]\d|Edge|[A-Z]{2,4}-\d+)/;
let left=new Map(), dev=0;
let CUR=''; async function scan(p,tag){ const a=await p.evaluate(()=>{const o=[];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){const t=n.nodeValue.trim();if(t&&n.parentElement&&!['SCRIPT','STYLE'].includes(n.parentElement.tagName))o.push(t)}document.querySelectorAll('[placeholder]').forEach(e=>o.push(e.placeholder));return o}); for(const t of a){ if(/[\u0900-\u097F]/.test(t)) dev++; if(ENG.test(t)&&!IGNORE.test(t)) left.set(t+'   [@'+CUR+']',1) } }
async function run(app,email,routes){ const cx=await br.createBrowserContext(); const p=await cx.newPage(); await p.setViewport({width:360,height:740,isMobile:true});
 await p.evaluateOnNewDocument(()=>localStorage.setItem('lang','hi'));
 await p.goto(BASE+'/'+app+'/',{waitUntil:'networkidle0'}); await p.waitForSelector('#e'); await sleep(300); await scan(p); await p.type('#e',email); await p.type('#p','demo1234'); await p.click('#go'); await sleep(1500);
 for(const r of routes){ CUR=app+'/'+r.slice(0,12); await p.goto(BASE+'/'+app+'/'+r,{waitUntil:'networkidle0'}); await sleep(800); await scan(p);
   const n=await p.evaluate(()=>document.querySelectorAll('button,a.btn,.chip').length);
   for(let i=0;i<n;i++){ const skip=await p.evaluate(i=>{const e=[...document.querySelectorAll('button,a.btn,.chip')][i];return !e||e.id==='lg'||e.id==='th'||/delete|mark|log ?out|logout|pause all|radd|hatay|\.csv/i.test(e.innerText||'')||/\.csv|\/api\/|wa\.me/.test(e.getAttribute('href')||'')},i); if(skip) continue;
     await p.evaluate(i=>{const e=[...document.querySelectorAll('button,a.btn,.chip')][i]; if(e&&!e.disabled) e.click()},i); await sleep(300); await scan(p);
     await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove())); if(!p.url().endsWith(r)){ await p.goto(BASE+'/'+app+'/'+r,{waitUntil:'networkidle0'}); await sleep(200);} } }
 await cx.close(); }
const ck=(await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'owner.a@demo.test',password:'demo1234'})})).headers.get('set-cookie').split(';')[0];
const mid=(await (await fetch(BASE+'/api/members',{headers:{...H,cookie:ck}})).json())[0].id;
await run('owner','owner.a@demo.test',['','#/members','#/add','#/plans','#/alerts','#/more','#/attendance','#/payments','#/agent','#/reports','#/member/'+mid,'#/edit/'+mid,'#/onboarding']);
await run('member','member.a@demo.test',['','#/more','#/receipts','#/messages','#/visits']);
console.log([...left.keys()].map(k=>'ENGLISH LEFT: '+k).join('\n')); console.log(`\nDevanagari nodes: ${dev}; English phrases left: ${left.size}`);
await br.close(); srv.kill(); process.exit(dev||left.size?1:0);
