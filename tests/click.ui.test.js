// Monkey test: on every screen, click every button/link/chip/tab (skipping delete/cancel/logout/pause-all) and make sure nothing throws, no API 5xx, no blank screen, no Devanagari.
import {spawn} from 'child_process'; import fs from 'fs'; import puppeteer from 'puppeteer-core';
const PORT=8133, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-click-'+Date.now();
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
const H={'x-requested-with':'spx','content-type':'application/json'};
const SKIP=/delete|cancel|log ?out|pause all|erase|remove|mark cancelled|refund/i;
let bad=0,clicks=0;
async function monkey(role,app,email,starts){
  const cx=await br.createBrowserContext(); const p=await cx.newPage(); await p.setViewport({width:360,height:740,isMobile:true,hasTouch:true});
  let issues=[]; p.on('pageerror',e=>issues.push('pageerror: '+e.message.slice(0,100))); p.on('response',r=>{ if(r.url().includes('/api/')&&r.status()>=500) issues.push('API '+r.status()+' '+r.url().replace(BASE,'')) });
  p.on('dialog',d=>d.dismiss().catch(()=>{}));
  await p.goto(BASE+'/'+app+'/',{waitUntil:'networkidle0'}); await p.waitForSelector('#e'); await p.type('#e',email); await p.type('#p','demo1234'); await p.click('#go'); await sleep(1500);
  for(const s of starts){
    await p.goto(BASE+'/'+app+'/'+s,{waitUntil:'networkidle0'}); await sleep(600);
    const count=await p.evaluate(()=>document.querySelectorAll('button,a.btn,.chip,nav a,.m').length);
    for(let i=0;i<count;i++){
      issues=[];
      const info=await p.evaluate(i=>{ const e=[...document.querySelectorAll('button,a.btn,.chip,nav a,.m')][i]; if(!e) return null; return {t:(e.innerText||e.id||'').trim().slice(0,30),href:e.getAttribute('href')||''} },i);
      if(!info||SKIP.test(info.t)||/\.csv|\/api\//.test(info.href)||/wa\.me/.test(info.href)) continue;
      try{ await p.evaluate(i=>{ const e=[...document.querySelectorAll('button,a.btn,.chip,nav a,.m')][i]; if(e&&!e.disabled) e.click() },i); }catch(e){ }
      await sleep(350); clicks++;
      const st=await p.evaluate(()=>({len:document.body.innerText.trim().length,dev:/[\u0900-\u097F]/.test(document.body.innerText),err:/Something went wrong/.test(document.body.innerText)}));
      const f=[...issues]; if(st.len<20) f.push('blank screen'); if(st.dev) f.push('Devanagari'); if(st.err) f.push('generic error text shown');
      if(f.length){ bad++; console.log('ISSUE',role,s||'home','click "'+info.t+'"',f.join(' ; ')); }
      // reset: remove modals and return to the start page
      await p.evaluate(()=>document.querySelectorAll('.modal').forEach(m=>m.remove())); if(!(await p.url()).endsWith('/'+s)) { await p.goto(BASE+'/'+app+'/'+s,{waitUntil:'networkidle0'}); await sleep(300); }
    }
  }
  await cx.close(); console.log('done',role);
}
const ck=(await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'owner.a@demo.test',password:'demo1234'})})).headers.get('set-cookie').split(';')[0];
const mid=(await (await fetch(BASE+'/api/members',{headers:{...H,cookie:ck}})).json())[0].id;
const S=['','#/members','#/add','#/plans','#/alerts','#/more','#/attendance','#/payments','#/agent','#/reports','#/member/'+mid,'#/edit/'+mid,'#/onboarding'];
await monkey('owner','owner','owner.a@demo.test',S);
await monkey('staff','owner','staff.a@demo.test',S.slice(0,-1));
await monkey('member','member','member.a@demo.test',['','#/more']);
await monkey('admin','admin','super@demo.test',['']);
console.log(`\n${clicks} clicks, ${bad} issues`); await br.close(); srv.kill(); process.exit(bad?1:0);
