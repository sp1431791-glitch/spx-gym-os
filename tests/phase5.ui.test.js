import {spawn} from 'child_process'; import fs from 'fs'; import assert from 'assert'; import puppeteer from 'puppeteer-core';
const PORT=8101, BASE='http://127.0.0.1:'+PORT, DIR='/tmp/spx-p5u-'+Date.now(), SHOTS='/downloads/shots/p5'; fs.mkdirSync(SHOTS,{recursive:true});
const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789',WF_BACKOFF_MS:'1'},stdio:['ignore','pipe','pipe']}); let log=''; srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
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

const SU=await login('super@demo.test'); { const me=await call(A,'GET','/me'); await call(SU,'POST',`/admin/gyms/${me.gym.id}/subscription`,{action:'upgrade',confirm:true}); }
const owner=await page(A);
const plans=await call(A,'GET','/plans');
const add=(n,ph,pay)=>call(A,'POST','/members',{full_name:n,whatsapp_number:ph,plan_id:plans[0].id,payment_status:pay,payment_method:'cash'});
const rahul=await add('Rahul Verma','9811100001','paid'), amit=await add('Amit Singh','9811100002','pending'); await add('Rahul Gupta','9811100003','paid');
await call(A,'POST','/attendance/manual',{member_id:amit.id,direction:'in'});
const ask=async(txt)=>{ await owner.evaluate(x=>{document.querySelector('#vt').value=x},txt); await jc(owner,'#vg'); await sleep(900); };
await t('Mic button is on the owner screen; sheet opens at 360px',async()=>{ await owner.goto(BASE+'/#/home'); await owner.waitForSelector('#mic',{timeout:20000}); await jc(owner,'#mic'); await owner.waitForSelector('#vs'); await shot(owner,'01-voice-sheet'); });
await t('Hinglish: "aaj kitne member aaye?" answers from real data',async()=>{ await ask('aaj kitne member aaye?'); const x=await owner.evaluate(()=>document.querySelector('#vo').innerText); assert(/Aaj 1 member aaye/.test(x),x); await shot(owner,'02-count-answer'); });
await t('Pending fee list shows the member',async()=>{ await ask('jin logon ki fees baki hai unki list dikhao'); const x=await owner.evaluate(()=>document.querySelector('#vo').innerText); assert(/Amit Singh/.test(x),x); await shot(owner,'03-pending-list'); });
await t('Two Rahuls: asks which one',async()=>{ await ask('rahul ki profile kholo'); await owner.waitForSelector('[data-go]'); assert.equal((await owner.$$('[data-go]')).length,2); await shot(owner,'04-choose'); });
await t('Pause command shows confirm; "No" changes nothing',async()=>{ await ask('amit ko pause karo'); await owner.waitForSelector('#yy'); await shot(owner,'05-confirm'); await jc(owner,'#nn'); await sleep(500); const m=await call(A,'GET','/members/'+amit.id); assert.equal(m.member.status,'active'); });
await t('Profile command opens the profile page',async()=>{ await ask('amit ki profile kholo'); await owner.waitForFunction(()=>location.hash.startsWith('#/member/'),{timeout:8000}); await shot(owner,'06-profile-opened'); });
await t('Control Center shows away-members card',async()=>{ await owner.goto(BASE+'/#/agent'); await owner.waitForFunction(()=>/Away members/.test(document.body.innerText),{timeout:15000}); await owner.evaluate(()=>[...document.querySelectorAll('h3')].find(h=>/Away members/.test(h.textContent)).scrollIntoView()); await shot(owner,'07-retention'); });
await br.close(); if(fail) console.log(log.slice(-800)); srv.kill(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
