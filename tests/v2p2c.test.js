// v2 Phase 2 part 3 API tests: install link, QR code, branded landing page, reset.
import {spawn} from 'child_process'; import assert from 'assert';
const DIR='/tmp/spx-v2p2c-'+Date.now(), PORT=8194, BASE='http://127.0.0.1:'+PORT; const H={'x-requested-with':'spx','content-type':'application/json'};
let log=''; const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',BILLING_OFF:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<80&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const login=async e=>{ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:e,password:'demo1234'})}); return (r.headers.get('set-cookie')||'').split(';')[0]; };
const call=async(ck,m,p,b)=>{ const r=await fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:ck},body:b&&m!=='GET'?JSON.stringify(b):undefined}); let j={}; try{j=await r.json()}catch{} return {s:r.status,j}; };
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
const SU=await login('super@demo.test'), OW=await login('owner.a@demo.test'), MB=await login('member.a@demo.test');
const G=(await call(SU,'GET','/admin/gyms')).j[0].id; let link;
await t('Owner gets a stable install link and an SVG QR code',async()=>{ const a=await call(OW,'GET','/install-link'); assert.equal(a.s,200); link=a.j; assert(/\/i\/[a-z0-9]{10}$/.test(link.url)); assert(link.qr_svg.startsWith('<?xml')||link.qr_svg.startsWith('<svg')); const b=await call(OW,'GET','/install-link'); assert.equal(b.j.code,link.code); });
await t('Admin sees the same link for the gym',async()=>{ const a=await call(SU,'GET','/admin/gyms/'+G+'/install'); assert.equal(a.j.code,link.code); });
await t('Member cannot get the owner link; logged out cannot either',async()=>{ assert.equal((await call(MB,'GET','/install-link')).s,403); assert.equal((await call('', 'GET','/install-link')).s,401); });
await t('Landing page is public, shows the gym name and escapes HTML in brand text',async()=>{ await call(SU,'PUT','/admin/gyms/'+G+'/config',{brand:{tagline:'<script>x</script> Train',primary:'#c0c0c0'}}); const r=await fetch(BASE+'/i/'+link.code); assert.equal(r.status,200); const h=await r.text(); assert(h.includes('Demo Gym A')); assert(!h.includes('<script>x</script>')); assert(h.includes('&lt;script&gt;')); assert(h.includes('#c0c0c0')); });
await t('Public brand lookup works; bad codes are 404',async()=>{ const r=await fetch(BASE+'/api/install/'+link.code); assert.equal(r.status,200); assert.equal((await r.json()).name,'Demo Gym A'); assert.equal((await fetch(BASE+'/i/zzzzzzzzzz')).status,404); assert.equal((await fetch(BASE+'/i/..%2f..%2fetc')).status,404); });
await t('Reset needs confirmation, then the old link stops working',async()=>{ assert.equal((await call(OW,'POST','/install-link/reset',{})).s,400); const r=await call(OW,'POST','/install-link/reset',{confirm:true}); assert.notEqual(r.j.code,link.code); assert.equal((await fetch(BASE+'/i/'+link.code)).status,404); assert.equal((await fetch(BASE+'/i/'+r.j.code)).status,200); });
console.log(pass+' passed, '+fail+' failed'); srv.kill(); process.exit(fail?1:0);
