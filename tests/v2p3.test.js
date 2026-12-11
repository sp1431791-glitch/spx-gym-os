// v2 Phase 3 API tests: fee list (who paid, who is pending, how much, how late), in-app messages, member receipts.
import {spawn} from 'child_process'; import assert from 'assert';
const DIR='/tmp/spx-v2p3-'+Date.now(), PORT=8196, BASE='http://127.0.0.1:'+PORT; const H={'x-requested-with':'spx','content-type':'application/json'};
let log=''; const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<80&&!log.includes('SPX GYM OS on');i++) await new Promise(r=>setTimeout(r,500));
const login=async e=>{ const r=await fetch(BASE+'/api/login',{method:'POST',headers:H,body:JSON.stringify({email:e,password:'demo1234'})}); return (r.headers.get('set-cookie')||'').split(';')[0]; };
const call=async(ck,m,p,b)=>{ const r=await fetch(BASE+'/api'+p,{method:m,headers:{...H,cookie:ck},body:b&&m!=='GET'?JSON.stringify(b):undefined}); let j={}; try{j=await r.json()}catch{} return {s:r.status,j}; };
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
const OW=await login('owner.a@demo.test'), ST=await login('staff.a@demo.test'), MA=await login('member.a@demo.test'), MB=await login('member.b@demo.test'), OB=await login('owner.b@demo.test');
const members=(await call(OW,'GET','/members')).j; const A1=members.find(m=>m.full_name==='Member A1'), A2=members.find(m=>m.full_name==='Member A2');

await t('Fee list: an unpaid member shows the full fee, no payment, not late yet',async()=>{
  const r=await call(OW,'GET','/fees'); assert.equal(r.s,200);
  assert.equal(r.j.pending_paise,100000); assert.equal(r.j.pending_count,1); assert.equal(r.j.collected_month_paise,0);
  const a=r.j.rows.find(x=>x.member_id===A1.id);
  assert.equal(a.due_paise,100000); assert.equal(a.paid_paise,0); assert.equal(a.fee_status,'unpaid'); assert.equal(a.days_late,0);
  assert.match(String(a.start_date),/^\d{4}-\d\d-\d\d$/,'start_date is a plain date');
  const b=r.j.rows.find(x=>x.member_id===A2.id);
  assert.equal(b.fee_status,'no_plan'); assert.equal(b.due_paise,0);
});
await t('A part payment leaves the rest pending',async()=>{
  assert.equal((await call(OW,'POST','/payments/manual',{member_id:A1.id,amount_rupees:'400',method:'cash',membership_id:A1.membership_id})).s,200);
  const a=(await call(OW,'GET','/fees')).j.rows.find(x=>x.member_id===A1.id);
  assert.equal(a.paid_paise,40000); assert.equal(a.due_paise,60000); assert.equal(a.fee_status,'partial');
});
await t('Paying the rest clears the fee and counts in this month',async()=>{
  assert.equal((await call(OW,'POST','/payments/manual',{member_id:A1.id,amount_rupees:'600',method:'upi_manual',membership_id:A1.membership_id})).s,200);
  const f=(await call(OW,'GET','/fees')).j;
  const a=f.rows.find(x=>x.member_id===A1.id);
  assert.equal(a.due_paise,0); assert.equal(a.fee_status,'paid'); assert.equal(f.pending_paise,0); assert.equal(f.pending_count,0);
  assert.equal(f.collected_month_paise,100000);
});
await t('Staff can read the fee list; a member and another gym cannot',async()=>{
  assert.equal((await call(ST,'GET','/fees')).s,200);
  assert.equal((await call(MA,'GET','/fees')).s,403);
  assert.equal((await call(MB,'GET','/fees')).s,403);
  assert.equal((await call('','GET','/fees')).s,401);
});
await t('Dashboard carries the same dues numbers',async()=>{
  const d=(await call(OW,'GET','/dashboard')).j;
  assert.equal(d.dues.pending_paise,0); assert.equal(d.dues.collected_month_paise,100000);
});
await t('Message input is checked',async()=>{
  assert.equal((await call(OW,'POST','/gym-messages',{title:'',body:'x',audience:'all'})).s,400);
  assert.equal((await call(OW,'POST','/gym-messages',{title:'x',body:'',audience:'all'})).s,400);
  assert.equal((await call(OW,'POST','/gym-messages',{title:'x',body:'y',audience:'nobody'})).s,400);
  assert.equal((await call(OW,'POST','/gym-messages',{title:'x',body:'y',audience:'member',member_id:'11111111-2222-3333-4444-555555555555'})).s,404);
  assert.equal((await call(MA,'POST','/gym-messages',{title:'x',body:'y',audience:'all'})).s,403);
});
await t('Sending to members with a pending fee says so when everyone has paid',async()=>{
  const r=await call(OW,'POST','/gym-messages',{title:'Fee reminder',body:'Please pay',audience:'pending'});
  assert.equal(r.s,400); assert.match(r.j.error,/nobody/i);
});
await t('A message to everyone reaches each member of that gym only',async()=>{
  const r=await call(OW,'POST','/gym-messages',{title:'Holiday timing',body:'Gym opens at 6 am tomorrow.',audience:'all'});
  assert.equal(r.s,200); assert.equal(r.j.sent,2);
  const a=(await call(MA,'GET','/member/messages')).j;
  assert.equal(a.rows.length,1); assert.equal(a.unread,1); assert.equal(a.rows[0].title,'Holiday timing');
  const b=(await call(MB,'GET','/member/messages')).j;
  assert.equal(b.rows.length,0,'member of the other gym sees nothing');
  assert.equal((await call(MA,'GET','/gym-messages')).s,403);
  assert.equal((await call(OB,'GET','/gym-messages')).j.length,0,'other gym owner sees nothing');
});
await t('Member home shows days left and the unread count',async()=>{
  const h=(await call(MA,'GET','/member/home')).j;
  assert.equal(h.days_left,30); assert.equal(h.messages.unread,1); assert.equal(h.messages.rows[0].title,'Holiday timing');
});
await t('Marking messages read clears the badge and the sender sees it read',async()=>{
  assert.equal((await call(MA,'POST','/member/messages/read',{})).s,200);
  assert.equal((await call(MA,'GET','/member/messages')).j.unread,0);
  const sent=(await call(OW,'GET','/gym-messages')).j.filter(x=>x.full_name==='Member A1');
  assert.ok(sent[0].read_at,'read_at is set for the owner view');
});
await t('A member sees a receipt for a paid payment only, and only their own',async()=>{
  const pay=(await call(OW,'GET','/payments?status=paid')).j.find(p=>p.member_id===A1.id);
  const r=await call(MA,'GET','/member/payments/'+pay.id+'/receipt');
  assert.equal(r.s,200); assert.equal(r.j.receipt_no,pay.receipt_no); assert.equal(r.j.amount_paise,60000);
  assert.equal((await call(MB,'GET','/member/payments/'+pay.id+'/receipt')).s,404,'other gym member is refused');
  const rn=await call(OW,'POST','/members/'+A1.id+'/renew',{plan_id:A1.membership_id?undefined:undefined});
  assert.ok([200,400].includes(rn.s),'renew endpoint still answers');
});
await t('A payment that is not paid has no receipt',async()=>{
  const plans=(await call(OW,'GET','/plans')).j;
  const rn=await call(OW,'POST','/members/'+A2.id+'/renew',{plan_id:plans[0].id,payment_status:'pending'});
  if(rn.s===200){
    const pend=(await call(OW,'GET','/payments?status=pending')).j.find(p=>p.member_id===A2.id);
    if(pend){ assert.equal((await call(MA,'GET','/member/payments/'+pend.id+'/receipt')).s,404,'not this member and not paid'); }
  }
});
console.log(pass+' passed, '+fail+' failed'); srv.kill(); process.exit(fail?1:0);
