// Phase 6: SaaS plans, gating, Super Admin API. Admin routes use the service connection, gated ONLY by role 'super_admin' in the dispatcher.
import crypto from 'crypto';
import {hashPw} from './db/seed.js';
export async function planOf(db,gym){ const {rows:[r]}=await db.query(`select s.plan,s.status,s.trial_ends_at,s.renews_on,p.features,p.name from subscriptions s left join platform_plans p on p.code=s.plan where s.gym_id=$1 order by s.created_at desc limit 1`,[gym]); return r||null; }
// Called for every logged-in non-super request. Returns an error {code,msg} or null.
export async function gate(db,u,method,path){
  if(u.role==='super_admin') return path.startsWith('/api/admin/')||['/api/me','/api/logout'].includes(path)?null:{code:403,msg:'Super admin uses the admin area only'};
  if(path.startsWith('/api/admin/')) return {code:403,msg:'You do not have permission for this'};
  if(!u.gym_id||['/api/me','/api/logout'].includes(path)) return null;
  const {rows:[g]}=await db.query(`select status from gyms where id=$1`,[u.gym_id]);
  if(!g||['suspended','cancelled'].includes(g.status)) return {code:403,msg:'This gym is suspended. Please contact support.'};
  // TRIAL ENFORCEMENT IS OFF (owner decision, 11 Dec): there is no billing behind the trial yet,
  // so a lapsed trial must never lock a gym out of its own app. The trial_days setting and the
  // subscription rows stay in place; only the read-only lock below can suspend a gym, and only a
  // super admin can set those statuses.
  if(method!=='GET'&&path!=='/api/support'){ const p=await planOf(db,u.gym_id);
    if(p&&['cancelled','suspended','past_due'].includes(p.status)) return {code:402,msg:'Your plan has ended or payment is due. You can view data, but changes are paused. Contact support to renew.'}; }
  return null;
}
export async function memberLimitError(db,gym){ const p=await planOf(db,gym); const lim=p?.features?.members; if(!lim) return null; const {rows:[c]}=await db.query(`select count(*)::int n from members where gym_id=$1 and deleted_at is null`,[gym]); return c.n>=lim?`Your ${p.name} plan allows ${lim} members. Ask support to upgrade.`:null; }
export async function hasFeature(db,gym,f){ const {rows:[c]}=await db.query(`select flags from gym_config where gym_id=$1`,[gym]); if(c&&f in c.flags) return !!c.flags[f]; const p=await planOf(db,gym); return !!p?.features?.[f]; }
export function register(c){
  const {R,db,HttpErr,need,audit,rateLimit}=c;
  const S=['super_admin']; const ok=u=>u.role==='super_admin';
  const setting=async k=>(await db.query(`select value from platform_settings where key=$1`,[k])).rows[0]?.value;
  R('GET','/api/admin/overview',{roles:S},async()=>{ const one=async s=>(await db.query(s)).rows[0].c;
    return {data:{gyms:(await db.query(`select status,count(*)::int n from gyms where deleted_at is null group by status`)).rows,
      mrr_paise:await one(`select coalesce(sum(price_paise),0)::int c from subscriptions where status='active'`),
      trials:await one(`select count(*)::int c from subscriptions where status='trial'`),
      automation_failures_7d:await one(`select count(*)::int c from automation_logs where status='failed' and created_at>now()-interval '7 days'`),
      open_support:await one(`select count(*)::int c from support_requests where status='open'`)}}; });
  R('GET','/api/admin/gyms',{roles:S},async({q})=>{ const qq=String(q?.q||'').trim().slice(0,60).toLowerCase(), st=String(q?.status||''), pl=String(q?.plan||''); const rows=(await db.query(`select g.id,g.name,g.city,g.owner_phone,g.status,g.created_at,s.plan,s.status sub_status,s.price_paise,s.trial_ends_at,s.renews_on,(select count(*)::int from members m where m.gym_id=g.id and m.deleted_at is null) members,(select u.email from users u where u.gym_id=g.id and u.role='owner' order by u.created_at limit 1) owner_email from gyms g left join lateral (select * from subscriptions x where x.gym_id=g.id order by created_at desc limit 1) s on true where g.deleted_at is null order by g.created_at desc`)).rows; return {data:rows.filter(x=>(!qq||(x.name||'').toLowerCase().includes(qq)||(x.city||'').toLowerCase().includes(qq))&&(!st||x.status===st||x.sub_status===st)&&(!pl||x.plan===pl))}; });
  R('POST','/api/admin/gyms',{roles:S},async({u,b})=>{
    need((b.name||'').trim(),'Enter the gym name'); need(/^\S+@\S+\.\S+$/.test(b.owner_email||''),'Enter a valid owner email'); need((b.owner_name||'').trim(),'Enter the owner name'); need((b.initial_password||'').length>=8,'Initial password must be at least 8 characters');
    const email=b.owner_email.trim().toLowerCase(); if((await db.query(`select 1 from auth.users where email=$1`,[email])).rows.length) throw new HttpErr(409,'This email is already registered');
    const gid=crypto.randomUUID(), uid=crypto.randomUUID(); const td=+(await setting('trial_days'))||14;
    const ph=String(b.owner_phone||'').replace(/[^\d+]/g,'').slice(0,16); if(ph&&ph.replace(/\D/g,'').length<10) throw new HttpErr(400,'Enter a phone number with at least 10 digits');
    await db.transaction(async tx=>{ await tx.query(`insert into gyms (id,name,status,owner_phone) values ($1,$2,'trial',$3)`,[gid,b.name.trim(),ph||null]); await tx.query(`insert into auth.users (id,email,password_hash) values ($1,$2,$3)`,[uid,email,hashPw(b.initial_password)]); await tx.query(`insert into users (id,gym_id,role,full_name,email) values ($1,$2,'owner',$3,$4)`,[uid,gid,b.owner_name.trim(),email]);
      await tx.query(`insert into subscriptions (gym_id,plan,price_paise,status,trial_ends_at) values ($1,'starter',(select price_paise from platform_plans where code='starter'),'trial',now()+($2||' days')::interval)`,[gid,String(td)]); });
    await audit(gid,u.id,u.role,'ADMIN_GYM_CREATED','gyms',gid); return {data:{id:gid}}; });
  R('POST','/api/admin/gyms/:id/phone',{roles:S},async({u,params,b})=>{ const ph=String(b.owner_phone||'').replace(/[^\d+]/g,'').slice(0,16)||null; if(ph&&ph.replace(/\D/g,'').length<10) throw new HttpErr(400,'Enter a phone number with at least 10 digits'); const r=await db.query(`update gyms set owner_phone=$2 where id=$1 and deleted_at is null returning id`,[params.id,ph]); if(!r.rows.length) throw new HttpErr(404,'Gym not found'); await audit(params.id,u.id,u.role,'ADMIN_GYM_PHONE','gyms',params.id,{owner_phone:ph}); return {data:{ok:true,owner_phone:ph}}; });
  // Super admin: set a new password for a gym owner who lost theirs. Nothing is emailed; the admin tells them.
  R('POST','/api/admin/gyms/:id/owner-password',{roles:S},async({u,params,b})=>{
    need(String(b.new_password||'').length>=8,'New password must be at least 8 characters');
    const {rows:[ow]}=await db.query(`select u.id,u.email from users u where u.gym_id=$1 and u.role='owner' and u.deleted_at is null order by u.created_at limit 1`,[params.id]);
    if(!ow) throw new HttpErr(404,'This gym has no owner login yet');
    await db.query(`update auth.users set password_hash=$2 where id=$1`,[ow.id,hashPw(String(b.new_password))]);
    await audit(params.id,u.id,u.role,'ADMIN_OWNER_PASSWORD_SET','users',ow.id);
    return {data:{ok:true,email:ow.email}};
  });
  const gymAction=(path,fn)=>R('POST','/api/admin/gyms/:id/'+path,{roles:S},async({u,params,b})=>{ need(b.confirm===true,'Confirm this action'); const {rows:[g]}=await db.query(`select id,status from gyms where id=$1 and deleted_at is null`,[params.id]); if(!g) throw new HttpErr(404,'Gym not found'); const r=await fn(g,b,u); return {data:r}; });
  gymAction('suspend',async(g,b,u)=>{ need((b.reason||'').trim().length>=3,'Write the reason'); await db.query(`update gyms set status='suspended' where id=$1`,[g.id]); await audit(g.id,u.id,u.role,'ADMIN_SUSPEND','gyms',g.id,{reason:b.reason}); return {ok:true}; });
  gymAction('reactivate',async(g,b,u)=>{ need(g.status==='suspended','Gym is not suspended'); const s=(await db.query(`select status from subscriptions where gym_id=$1 order by created_at desc limit 1`,[g.id])).rows[0]; await db.query(`update gyms set status=$2 where id=$1`,[g.id,s?.status==='trial'?'trial':'active']); await audit(g.id,u.id,u.role,'ADMIN_REACTIVATE','gyms',g.id); return {ok:true}; });
  gymAction('subscription',async(g,b,u)=>{ need(['upgrade','downgrade','cancel'].includes(b.action),'Choose upgrade, downgrade or cancel'); const {rows:[s]}=await db.query(`select id,plan from subscriptions where gym_id=$1 order by created_at desc limit 1`,[g.id]); if(!s) throw new HttpErr(404,'No subscription');
    if(b.action==='cancel'){ await db.query(`update subscriptions set status='cancelled' where id=$1`,[s.id]); await audit(g.id,u.id,u.role,'ADMIN_SUB_CANCEL','subscriptions',s.id); return {ok:true}; }
    const to=b.action==='upgrade'?'pro':'starter'; need(s.plan!==to,'Gym is already on '+to);
    if(to==='starter'){ const lim=(await db.query(`select features from platform_plans where code='starter'`)).rows[0].features.members; const n=(await db.query(`select count(*)::int n from members where gym_id=$1 and deleted_at is null`,[g.id])).rows[0].n; need(n<=lim,`Gym has ${n} members, Starter allows ${lim}. Downgrade is blocked.`); }
    await db.query(`update subscriptions set plan=$2 where id=$1`,[s.id,to]); await audit(g.id,u.id,u.role,'ADMIN_SUB_'+b.action.toUpperCase(),'subscriptions',s.id,{to}); return {ok:true,plan:to,note:'The new price applies from the next invoice.'}; });
  R('GET','/api/admin/plans',{roles:S},async()=>({data:(await db.query(`select code,name,price_paise,features from platform_plans order by price_paise`)).rows}));
  R('PUT','/api/admin/plans/:code',{roles:S},async({u,params,b})=>{ need(['starter','pro'].includes(params.code),'Unknown plan'); need(+b.price_rupees>=0&&+b.price_rupees<=100000,'Enter a price between 0 and 100000'); const p=Math.round(+b.price_rupees*100);
    await db.query(`update platform_plans set price_paise=$2 where code=$1`,[params.code,p]); await audit(null,u.id,u.role,'ADMIN_PLAN_PRICE','platform_plans',params.code,{price_paise:p}); return {data:{ok:true,note:'Existing invoices keep their price. New invoices use this price.'}}; });
  // Invoice = a subscription_transactions row. Price is read from the plan at creation time and frozen on the row.
  R('POST','/api/admin/gyms/:id/invoice',{roles:S},async({u,params})=>{ const {rows:[s]}=await db.query(`select s.id,s.plan,p.price_paise from subscriptions s join platform_plans p on p.code=s.plan where s.gym_id=$1 order by s.created_at desc limit 1`,[params.id]); if(!s) throw new HttpErr(404,'No subscription'); if((await db.query(`select 1 from subscription_transactions where subscription_id=$1 and status='pending' and kind='renewal'`,[s.id])).rows.length) throw new HttpErr(409,'This gym already has an unpaid invoice. Mark it paid first.');
    const r=(await db.query(`insert into subscription_transactions (gym_id,subscription_id,amount_paise) values ($1,$2,$3) returning id,amount_paise`,[params.id,s.id,s.price_paise])).rows[0]; await db.query(`update subscriptions set price_paise=$2 where id=$1`,[s.id,s.price_paise]); await audit(params.id,u.id,u.role,'ADMIN_INVOICE','subscription_transactions',r.id,{amount_paise:r.amount_paise}); return {data:r}; });
  R('GET','/api/admin/gyms/:id/invoices',{roles:S},async({params})=>({data:(await db.query(`select id,amount_paise,status,created_at from subscription_transactions where gym_id=$1 order by created_at desc`,[params.id])).rows}));
  R('POST','/api/admin/invoices/:id/mark-paid',{roles:S},async({u,params,b})=>{ need(b.confirm===true,'Confirm that the money was received'); const {rows:[t]}=await db.query(`update subscription_transactions set status='paid' where id=$1 and status='pending' returning id,gym_id,subscription_id`,[params.id]); if(!t) throw new HttpErr(400,'Invoice is not pending');
    await db.query(`update subscriptions set status='active',renews_on=(now() at time zone 'Asia/Kolkata')::date+30 where id=$1`,[t.subscription_id]); await db.query(`update gyms set status='active' where id=$1 and status='trial'`,[t.gym_id]); await audit(t.gym_id,u.id,u.role,'ADMIN_INVOICE_PAID','subscription_transactions',t.id,{manual:true}); return {data:{ok:true}}; });
  R('GET','/api/admin/health',{roles:S},async()=>{ const one=async s=>(await db.query(s)).rows[0].c; return {data:{database:'ok',time:new Date().toISOString(),uptime_s:Math.round(process.uptime()),
    integrations:(await db.query(`select provider,count(*) filter (where secret_ciphertext is not null)::int configured,count(*)::int rows from integration_settings group by provider`)).rows,
    automation_failures:(await db.query(`select g.name gym,count(*)::int n,max(l.created_at) last from automation_logs l join gyms g on g.id=l.gym_id where l.status='failed' and l.created_at>now()-interval '7 days' group by g.name order by n desc limit 20`)).rows,
    errors_24h:await one(`select count(*)::int c from error_events where created_at>now()-interval '24 hours'`),recent_errors:(await db.query(`select created_at,kind,route,status,message from error_events order by id desc limit 20`)).rows}}; });
  R('GET','/api/admin/support',{roles:S},async()=>({data:(await db.query(`select s.id,s.subject,s.body,s.status,s.created_at,g.name gym from support_requests s join gyms g on g.id=s.gym_id order by (s.status='open') desc,s.created_at desc limit 100`)).rows}));
  R('POST','/api/admin/support/:id/close',{roles:S},async({u,params})=>{ await db.query(`update support_requests set status='closed',closed_at=now() where id=$1`,[params.id]); await audit(null,u.id,u.role,'ADMIN_SUPPORT_CLOSED','support_requests',params.id); return {data:{ok:true}}; });
  R('GET','/api/admin/settings',{roles:S},async()=>({data:{trial_days:await setting('trial_days')}}));
  R('PUT','/api/admin/settings',{roles:S},async({u,b})=>{ need(Number.isInteger(+b.trial_days)&&+b.trial_days>=0&&+b.trial_days<=90,'Trial days must be 0 to 90'); await db.query(`insert into platform_settings values ('trial_days',$1) on conflict (key) do update set value=excluded.value`,[JSON.stringify(+b.trial_days)]); await audit(null,u.id,u.role,'ADMIN_SETTINGS','platform_settings','trial_days',{trial_days:+b.trial_days}); return {data:{ok:true}}; });
  // Owner side
  R('GET','/api/subscription',{roles:['owner']},async({u})=>({data:{plan:await planOf(db,u.gym_id),invoices:(await db.query(`select id,amount_paise,status,created_at from subscription_transactions where gym_id=$1 order by created_at desc limit 20`,[u.gym_id])).rows}}));
  R('POST','/api/support',{roles:['owner']},async({u,b})=>{ need((b.subject||'').trim().length>=3,'Write a subject'); need((b.body||'').trim().length>=3,'Describe the problem'); const r=(await db.query(`insert into support_requests (gym_id,user_id,subject,body) values ($1,$2,$3,$4) returning id`,[u.gym_id,u.id,b.subject.trim().slice(0,200),b.body.trim().slice(0,4000)])).rows[0]; return {data:r}; });
}
