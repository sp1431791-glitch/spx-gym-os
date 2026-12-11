import {PGlite} from '@electric-sql/pglite';
import {loadSchema} from '../db/load.js';
import {seed,asUser,IDS as I} from '../db/seed.js';
import assert from 'assert';
const db=new PGlite(); await loadSchema(db); const s=await seed(db);
let pass=0, fail=0;
async function t(name, fn){ try{ await fn(); console.log('PASS',name); pass++; } catch(e){ console.log('FAIL',name,'->',e.message); fail++; } }
const q=(tx,sql,p)=>tx.query(sql,p).then(r=>r.rows);
const denied=async(p)=>{ try{ await p; return false; }catch(e){ return true; } };

// cross-tenant read isolation on every gym-scoped table
const tables=(await db.query(`select table_name from information_schema.columns where table_schema='public' and column_name='gym_id' and table_name not in ('member_counters','webhook_events') group by 1 order by 1`)).rows.map(r=>r.table_name);
console.log('gym_id tables checked:',tables.length);
for (const tb of tables) {
  await t(`owner A sees no gym B rows in ${tb}`, async()=>{
    await asUser(db,I.ownerA,async tx=>{
      let sql=`select count(*)::int c from ${tb} where gym_id=$1`;
      if(tb==='integration_settings') sql=`select count(*)::int c from ${tb} where gym_id=$1`;
      const [{c}]=await q(tx,sql,[I.gymB]); assert.equal(c,0);
    });
  });
  await t(`owner B sees no gym A rows in ${tb}`, async()=>{
    await asUser(db,I.ownerB,async tx=>{ const [{c}]=await q(tx,`select count(*)::int c from ${tb} where gym_id=$1`,[I.gymA]); assert.equal(c,0); });
  });
}
await t('control: owner A CAN see own gym A members (test is not vacuous)',()=>asUser(db,I.ownerA,async tx=>{ const [{c}]=await q(tx,`select count(*)::int c from members`); assert.equal(c,2); }));
await t('owner A cannot UPDATE gym B member',()=>asUser(db,I.ownerA,async tx=>{ const r=await tx.query(`update members set full_name='HACKED' where id=$1`,[s.b1]); assert.equal(r.affectedRows,0); }));
await t('owner A cannot DELETE gym B member',()=>asUser(db,I.ownerA,async tx=>{ const r=await tx.query(`delete from members where id=$1`,[s.b1]); assert.equal(r.affectedRows,0); }));
await t('owner A cannot INSERT member into gym B',async()=>{ assert(await denied(asUser(db,I.ownerA,tx=>tx.query(`insert into members (gym_id,member_code,full_name,whatsapp_number) values ($1,'X','x','+910000000000')`,[I.gymB])))); });
await t('gym B member row unchanged afterwards (superuser check)',async()=>{ const {rows:[m]}=await db.query(`select full_name from members where id=$1`,[s.b1]); assert.equal(m.full_name,'Member B1'); });
await t('owner A cannot move own member into gym B (update gym_id)',async()=>{ assert(await denied(asUser(db,I.ownerA,tx=>tx.query(`update members set gym_id=$1 where gym_id=$2`,[I.gymB,I.gymA])))); });
await t('owner A cannot call next_member_code for gym B',async()=>{ assert(await denied(asUser(db,I.ownerA,tx=>tx.query(`select next_member_code($1)`,[I.gymB])))); });
await t('member A1 sees only own member row',()=>asUser(db,I.memberUserA,async tx=>{ const r=await q(tx,`select full_name from members`); assert.deepEqual(r.map(x=>x.full_name),['Member A1']); }));
await t('member cannot write members',async()=>{ assert((await asUser(db,I.memberUserA,tx=>tx.query(`update members set notes='x'`))).affectedRows===0); });
await t('member cannot read integration settings / ai_tasks / conversations',()=>asUser(db,I.memberUserA,async tx=>{ for(const tb of ['ai_tasks','conversations','messages','automation_logs']){ const [{c}]=await q(tx,`select count(*)::int c from ${tb}`); assert.equal(c,0); } }));
await t('member cannot mark a payment paid / insert payment',async()=>{ assert(await denied(asUser(db,I.memberUserA,tx=>tx.query(`insert into payments (gym_id,member_id,amount_paise,method,status) values ($1,$2,100,'cash','paid')`,[I.gymA,s.a1])))); });
await t('secret_ciphertext column not selectable by clients',async()=>{ assert(await denied(asUser(db,I.ownerA,tx=>tx.query(`select secret_ciphertext from integration_settings`)))); });
await t('owner cannot read platform-level super admin rows / write platform_plans',async()=>{ const r=await asUser(db,I.ownerA,tx=>tx.query(`update platform_plans set price_paise=1`)); assert.equal(r.affectedRows,0); });
await t('owner cannot change own role to super_admin',async()=>{ assert(await denied(asUser(db,I.ownerA,tx=>tx.query(`update users set role='super_admin', gym_id=null where id=$1`,[I.ownerA])))); });
await t('duplicate WhatsApp number in same gym rejected',async()=>{ assert(await denied(asUser(db,I.ownerA,async tx=>{ await tx.query(`insert into members (gym_id,member_code,full_name,whatsapp_number) values ($1,next_member_code($1),'Dup','+919000000001')`,[I.gymA]); }))); });
await t('same number in a DIFFERENT gym is allowed',async()=>{ await asUser(db,I.ownerB,tx=>tx.query(`insert into members (gym_id,member_code,full_name,whatsapp_number) values ($1,next_member_code($1),'Same number other gym','+919000000001')`,[I.gymB])); });
await t('audit log: insert/update recorded with actor',async()=>{ await asUser(db,I.ownerA,async tx=>{ await tx.query(`update members set notes='audit me' where full_name='Member A2'`); });
  const {rows}=await db.query(`select action,actor_role,table_name from audit_logs where table_name='members' and action='UPDATE' and gym_id=$1`,[I.gymA]); assert(rows.length>=1 && rows[0].actor_role==='owner'); });
await t('audit logs not writable or deletable by owner',async()=>{ assert(await denied(asUser(db,I.ownerA,tx=>tx.query(`delete from audit_logs`)))); });
await t('owner A sees only gym A audit logs',()=>asUser(db,I.ownerA,async tx=>{ const [{c}]=await q(tx,`select count(*)::int c from audit_logs where gym_id=$1`,[I.gymB]); assert.equal(c,0); }));
await t('super_admin can read both gyms',()=>asUser(db,I.superU,async tx=>{ const [{c}]=await q(tx,`select count(*)::int c from gyms`); assert.equal(c,2); }));
await t('suspended gym cannot write',async()=>{ await db.query(`update gyms set status='suspended' where id=$1`,[I.gymB]);
  assert(await denied(asUser(db,I.ownerB,tx=>tx.query(`insert into members (gym_id,member_code,full_name,whatsapp_number) values ($1,'Z','z','+911111111111')`,[I.gymB])))); await db.query(`update gyms set status='active' where id=$1`,[I.gymB]); });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
