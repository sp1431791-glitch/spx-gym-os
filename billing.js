// v2 Phase 2: recurring billing job and auto-block. Never takes money: it only creates invoices and changes access.
// Money is recorded only by the owner entry (mark-paid) or a signed webhook. Grace days default to 3.
import {sendEmail} from './phase1.js';
export const GRACE_DAYS=+process.env.BILLING_GRACE_DAYS||3;
const istToday=()=>new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);
export async function runBilling(db,today=istToday(),audit=null){
  const out={invoiced:0,blocked:0};
  // 1. invoice every active subscription whose renewal date has come
  const {rows:due}=await db.query(`select s.id,s.gym_id,s.price_paise,s.renews_on from subscriptions s join gyms g on g.id=s.gym_id where s.status='active' and s.renews_on is not null and s.renews_on<=$1::date and g.deleted_at is null and not exists (select 1 from subscription_transactions t where t.subscription_id=s.id and t.status='pending' and t.kind='renewal')`,[today]);
  for(const s of due){ await db.query(`insert into subscription_transactions(gym_id,subscription_id,amount_paise,due_on,kind) values ($1,$2,$3,$4,'renewal')`,[s.gym_id,s.id,s.price_paise,s.renews_on]); out.invoiced++;
    await ownerMail(db,s.gym_id,'Your SPX GYM OS invoice is ready','A new invoice is due on '+s.renews_on+'. Please pay within '+GRACE_DAYS+' days after the due date to keep full access.'); }
  // 2. block when an invoice is unpaid past the grace period (the gym keeps read-only access and can export its data)
  const {rows:late}=await db.query(`select distinct s.id,s.gym_id from subscriptions s join subscription_transactions t on t.subscription_id=s.id where s.status='active' and t.status='pending' and t.kind='renewal' and t.due_on is not null and t.due_on+$2::int < $1::date`,[today,GRACE_DAYS]);
  for(const s of late){ await db.query(`update subscriptions set status='past_due' where id=$1`,[s.id]); out.blocked++;
    await ownerMail(db,s.gym_id,'Your SPX GYM OS access is now read-only','Your invoice is unpaid past the grace period. You can still view and export your data. Pay the invoice to restore full access.');
    if(audit) await audit(s.gym_id,null,null,'BILLING_AUTO_BLOCK','subscriptions',s.id); }
  return out;
}
async function ownerMail(db,gym,subject,body){ const {rows}=await db.query(`select email from users where gym_id=$1 and role='owner' and email is not null`,[gym]); for(const r of rows) await sendEmail(db,{to:r.email,subject,body,gym_id:gym}); }
export function register(c){
  const {R,db,audit,need,HttpErr}=c;
  R('POST','/api/admin/billing/run',{roles:['super_admin']},async({u,b})=>{ need(b.confirm===true,'Confirm running billing now'); const day=b.today&&process.env.SEED_TEST==='1'?String(b.today):undefined; const r=await runBilling(db,day,audit); await audit(null,u.id,u.role,'ADMIN_BILLING_RUN','subscriptions',null,r); return {data:r}; });
  if(process.env.BILLING_OFF!=='1'){ const tick=()=>runBilling(db,undefined,audit).catch(e=>console.log('billing error',e.message)); setTimeout(tick,+process.env.BILLING_FIRST_MS||120e3).unref(); setInterval(tick,+process.env.BILLING_CHECK_MS||3600e3).unref(); }
}
