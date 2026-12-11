import pg from 'pg'; import fs from 'fs';
const c=new pg.Client({connectionString:fs.readFileSync('/tmp/dburl.txt','utf8').trim(),ssl:{rejectUnauthorized:false}});
await c.connect();
const G='4f0e1b1e-b360-4df8-b723-e8ef40ba6c28';
const one=async(s,p=[])=>(await c.query(s,p)).rows[0];
const run=async(s,p=[])=>(await c.query(s,p)).rowCount;
const out={};
const m=await one("select id,user_id from members where gym_id=$1 and member_code='SPX-0001'",[G]);
await c.query('begin');
out.payments=await run("delete from payments where gym_id=$1 and receipt_no='RC-2026-00001'",[G]);
out.att_events=await run("delete from attendance_events where gym_id=$1 and member_id=$2",[G,m.id]);
out.attendance=await run("delete from attendance where gym_id=$1 and member_id=$2",[G,m.id]);
if(m.user_id){
  out.members_unlinked=await run("update members set user_id=null where id=$1",[m.id]);
  out.users=await run("delete from users where id=$1",[m.user_id]);
  try{ out.auth_users=await run("delete from auth.users where id=$1",[m.user_id]) }catch(e){ out.auth_users='skip' }
}
out.member_demo_links=await run("delete from demo_links where gym_id=$1 and role='member'",[G]);
await c.query('commit');
out.state=await one(`select
 (select count(*) from members where gym_id=$1 and deleted_at is null) members,
 (select count(*) from payments where gym_id=$1) payments,
 (select count(*) from attendance where gym_id=$1) visits,
 (select count(*) from demo_links where gym_id=$1) demo_links`,[G]);
console.log(JSON.stringify(out,null,1));
await c.end();
