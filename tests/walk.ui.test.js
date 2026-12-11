// Role-by-role walk of every screen on a phone-size browser. Checks: no error text, no undefined/NaN, no Devanagari, no sideways scroll, no console errors, no failed API calls.
import {spawn} from 'child_process'; import fs from 'fs'; import puppeteer from 'puppeteer-core';
const PORT=8131, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-walk-'+Date.now(), SHOTS='/downloads/shots/walk'; fs.mkdirSync(SHOTS,{recursive:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<60&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const br=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']});
const H={'x-requested-with':'spx','content-type':'application/json'};
let bad=0,n=0;
async function walk(role,app,email,routes){
  const cx=await br.createBrowserContext(); const p=await cx.newPage(); await p.setViewport({width:360,height:740,deviceScaleFactor:1,isMobile:true,hasTouch:true});
  let issues=[]; p.on('console',m=>{ if(m.type()==='error'&&!/401|favicon/.test(m.text())) issues.push('console: '+m.text().slice(0,120)) }); p.on('pageerror',e=>issues.push('pageerror: '+e.message.slice(0,120)));
  p.on('response',r=>{ if(r.url().includes('/api/')&&r.status()>=500) issues.push('API '+r.status()+' '+r.url()) });
  await p.goto(BASE+'/'+app+'/',{waitUntil:'networkidle0'}); await p.waitForSelector('#e'); await p.type('#e',email); await p.type('#p','demo1234'); await p.click('#go'); await sleep(1500);
  for(const r of routes){ issues=[]; n++;
    await p.goto(BASE+'/'+app+'/'+r,{waitUntil:'networkidle0'}); await sleep(900);
    const res=await p.evaluate(()=>({t:document.body.innerText,sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,err:[...document.querySelectorAll('.err')].map(e=>e.textContent).filter(Boolean)}));
    const f=[...issues];
    if(/Something went wrong|undefined|NaN|\[object|null\b/.test(res.t)) f.push('bad text: '+(res.t.match(/Something went wrong|undefined|NaN|\[object[^\]]*\]|null\b/)||[''])[0]);
    if(/[\u0900-\u097F]/.test(res.t)) f.push('Devanagari on screen');
    if(res.sw>res.cw+2) f.push('sideways scroll '+res.sw+'>'+res.cw);
    if(res.err.length) f.push('error box: '+res.err.join('|').slice(0,100));
    const name=`${role}-${r.replace(/[^a-z0-9]+/gi,'_')||'home'}`; await p.screenshot({path:`${SHOTS}/${name}.png`});
    console.log(f.length?'ISSUE':'ok   ',role,r||'(home)',f.join(' ; ')); if(f.length) bad++;
  }
  await cx.close();
}
const L=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:'owner.a@demo.test',password:'demo1234'})}); const ck=L.headers.get('set-cookie').split(';')[0];
const ms=await (await fetch(BASE+'/api/members',{headers:{...H,cookie:ck}})).json(); const mid=ms[0].id;
const common=['','#/home','#/members','#/add','#/plans','#/alerts','#/more','#/attendance','#/payments','#/agent','#/reports','#/member/'+mid,'#/edit/'+mid];
await walk('owner','owner','owner.a@demo.test',[...common,'#/onboarding']);
await walk('staff','owner','staff.a@demo.test',common);
await walk('member','member','member.a@demo.test',['','#/home','#/more','#/members','#/payments']);
await walk('admin','admin','super@demo.test',['','#/home']);
console.log(`\n${n} screens walked, ${bad} with issues`); await br.close(); srv.kill(); process.exit(bad?1:0);
