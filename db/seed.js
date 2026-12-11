// Seed: two gyms, users in each role, plans, a few members. Fake demo data only.
import crypto from 'crypto';
export const IDS = {
  gymA:'11111111-1111-1111-1111-111111111111', gymB:'22222222-2222-2222-2222-222222222222',
  ownerA:'a0000000-0000-0000-0000-000000000001', staffA:'a0000000-0000-0000-0000-000000000002', memberUserA:'a0000000-0000-0000-0000-000000000003',
  ownerB:'b0000000-0000-0000-0000-000000000001', memberUserB:'b0000000-0000-0000-0000-000000000003',
  superU:'c0000000-0000-0000-0000-000000000001',
};
export function hashPw(pw){ const salt=crypto.randomBytes(16).toString('hex'); return salt+':'+crypto.scryptSync(pw,salt,32).toString('hex'); }
export function checkPw(pw,h){ const [salt,hex]=h.split(':'); return crypto.timingSafeEqual(Buffer.from(hex,'hex'),crypto.scryptSync(pw,salt,32)); }
export async function seed(db){
  const I=IDS, pw=hashPw('demo1234');
  await db.query(`insert into gyms (id,name,city,lat,lng) values ($1,'Demo Gym A','Lucknow',26.8467,80.9462),($2,'Demo Gym B','Kanpur',26.4499,80.3319)`,[I.gymA,I.gymB]);
  const au=[[I.ownerA,'owner.a@demo.test'],[I.staffA,'staff.a@demo.test'],[I.memberUserA,'member.a@demo.test'],[I.ownerB,'owner.b@demo.test'],[I.memberUserB,'member.b@demo.test'],[I.superU,'super@demo.test']];
  for (const [id,e] of au) await db.query(`insert into auth.users (id,email,password_hash) values ($1,$2,$3)`,[id,e,pw]);
  const us=[[I.ownerA,I.gymA,'owner','Owner A'],[I.staffA,I.gymA,'staff','Staff A'],[I.memberUserA,I.gymA,'member','Member A1'],[I.ownerB,I.gymB,'owner','Owner B'],[I.memberUserB,I.gymB,'member','Member B1'],[I.superU,null,'super_admin','Platform Admin']];
  for (const [id,g,r,n] of us) await db.query(`insert into users (id,gym_id,role,full_name,email) values ($1,$2,$3,$4,(select email from auth.users where id=$1))`,[id,g,r,n]);
  await db.query(`insert into platform_plans values ('starter','Starter',49900,'{"members":200}'),('pro','Pro',59900,'{"members":500,"voice":true}')`);
  await db.query(`insert into membership_plans (gym_id,name,duration_days,price_paise) values ($1,'Monthly',30,100000),($1,'Quarterly',90,270000),($2,'Monthly',30,80000)`,[I.gymA,I.gymB]);
  await db.query(`insert into staff (gym_id,user_id,title) values ($1,$2,'Trainer')`,[I.gymA,I.staffA]);
  const mem=async(g,name,wa,user)=>{
    const {rows:[m]}=await db.query(`insert into members (gym_id,member_code,full_name,whatsapp_number,user_id) values ($1,next_member_code($1),$2,$3,$4) returning id`,[g,name,wa,user||null]); return m.id; };
  const a1=await mem(I.gymA,'Member A1','+919000000001',I.memberUserA);
  await mem(I.gymA,'Member A2','+919000000003');
  const b1=await mem(I.gymB,'Member B1','+919000000002',I.memberUserB);
  const pl=async(g,n)=>(await db.query(`select id,price_paise,duration_days from membership_plans where gym_id=$1 and name=$2`,[g,n])).rows[0];
  const pa=await pl(I.gymA,'Monthly'), pb=await pl(I.gymB,'Monthly');
  await db.query(`insert into memberships (gym_id,member_id,plan_id,start_date,end_date,fee_paise,status) values ($1,$2,$3,current_date,current_date+30,$4,'active')`,[I.gymA,a1,pa.id,pa.price_paise]);
  await db.query(`insert into memberships (gym_id,member_id,plan_id,start_date,end_date,fee_paise,status) values ($1,$2,$3,current_date,current_date+30,$4,'active')`,[I.gymB,b1,pb.id,pb.price_paise]);
  await db.query(`insert into subscriptions (gym_id,plan,price_paise,status,trial_ends_at) values ($1,'starter',49900,'trial',now()+interval '14 days'),($2,'starter',49900,'trial',now()+interval '14 days')`,[I.gymA,I.gymB]);
  return {a1,b1};
}
// Run fn inside a transaction as the given logged-in user with RLS enforced.
export async function asUser(db, userId, fn){
  return db.transaction(async tx=>{
    await tx.query(`select set_config('request.jwt.claim.sub',$1,true)`,[userId||'']);
    await tx.query(`set local role authenticated`);
    await tx.query(`set local timezone='Asia/Kolkata'`);
    return fn(tx);
  });
}
