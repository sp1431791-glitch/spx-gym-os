// v2 Phase 1: admin two-factor login (TOTP, RFC 6238), mock email provider, admin gym search, full support messages.
import crypto from 'crypto';
const B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const b32enc=buf=>{ let bits='',o=''; for(const x of buf) bits+=x.toString(2).padStart(8,'0'); for(let i=0;i<bits.length;i+=5) o+=B32[parseInt(bits.slice(i,i+5).padEnd(5,'0'),2)]; return o; };
export const b32dec=s=>{ let bits=''; for(const c of s.replace(/=+$/,'').toUpperCase()){ const v=B32.indexOf(c); if(v<0) throw new Error('bad base32'); bits+=v.toString(2).padStart(5,'0'); } const out=[]; for(let i=0;i+8<=bits.length;i+=8) out.push(parseInt(bits.slice(i,i+8),2)); return Buffer.from(out); };
export function hotp(secret,counter){ const b=Buffer.alloc(8); b.writeBigUInt64BE(BigInt(counter)); const h=crypto.createHmac('sha1',secret).update(b).digest(); const o=h[19]&15; const n=((h[o]&0x7f)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3]; return String(n%1e6).padStart(6,'0'); }
// returns the matching counter (so a code cannot be used twice) or null
export function totpCheck(secret,code,now=Date.now(),window=1){ code=String(code||'').replace(/\s/g,''); if(!/^\d{6}$/.test(code)) return null; const c=Math.floor(now/30000); for(let d=-window;d<=window;d++){ const a=Buffer.from(hotp(secret,c+d)),b=Buffer.from(code); if(crypto.timingSafeEqual(a,b)) return c+d; } return null; }
export const makeKey=secretHex=>crypto.createHash('sha256').update('totp:'+secretHex).digest();
export const enc=(key,txt)=>{ const iv=crypto.randomBytes(12); const c=crypto.createCipheriv('aes-256-gcm',key,iv); const e=Buffer.concat([c.update(txt,'utf8'),c.final()]); return [iv,c.getAuthTag(),e].map(x=>x.toString('base64')).join('.'); };
export const dec=(key,s)=>{ const [iv,tag,e]=s.split('.').map(x=>Buffer.from(x,'base64')); const d=crypto.createDecipheriv('aes-256-gcm',key,iv); d.setAuthTag(tag); return Buffer.concat([d.update(e),d.final()]).toString('utf8'); };
// Mock email provider: saved in the outbox, never sent. A real provider is added later (needs the owner's account).
export async function sendEmail(db,{to,subject,body,gym_id=null}){ await db.query(`insert into email_outbox(to_addr,subject,body,gym_id) values ($1,$2,$3,$4)`,[String(to).slice(0,200),String(subject).slice(0,200),String(body).slice(0,5000),gym_id]); return {status:'mock_saved'}; }
export function register(c){
  const {R,db,HttpErr,need,audit,rateLimit,KEY}=c; const S=['super_admin']; const key=makeKey(KEY);
  const rowOf=async uid=>(await db.query(`select secret_enc,enabled,last_counter from admin_totp where user_id=$1`,[uid])).rows[0];
  R('GET','/api/admin/2fa',{roles:S},async({u})=>{ const r=await rowOf(u.id); return {data:{enabled:!!r?.enabled,pending:!!r&&!r.enabled}}; });
  R('POST','/api/admin/2fa/setup',{roles:S},async({u})=>{ const r=await rowOf(u.id); need(!r?.enabled,'Two-factor login is already on. Turn it off first.');
    const sec=crypto.randomBytes(20); const k=b32enc(sec);
    await db.query(`insert into admin_totp(user_id,secret_enc,enabled) values ($1,$2,false) on conflict (user_id) do update set secret_enc=$2,enabled=false,last_counter=null`,[u.id,enc(key,k)]);
    return {data:{secret:k,otpauth:`otpauth://totp/SPX%20GYM%20OS:${encodeURIComponent(u.email||'admin')}?secret=${k}&issuer=SPX%20GYM%20OS&digits=6&period=30`}}; });
  R('POST','/api/admin/2fa/enable',{roles:S},async({u,b})=>{ rateLimit('2fa:'+u.id,10,600e3); const r=await rowOf(u.id); need(r&&!r.enabled,'Start the setup first');
    const cn=totpCheck(b32dec(dec(key,r.secret_enc)),b.code); if(cn===null) throw new HttpErr(400,'That code is wrong or expired. Check the time on your phone.');
    await db.query(`update admin_totp set enabled=true,last_counter=$2 where user_id=$1`,[u.id,cn]); await audit(null,u.id,u.role,'ADMIN_2FA_ON','admin_totp',u.id); await sendEmail(db,{to:u.email||'admin',subject:'Two-factor login turned on',body:'Two-factor login was turned on for your SPX GYM OS admin account. If this was not you, change your password.'}); return {data:{ok:true}}; });
  R('POST','/api/admin/2fa/disable',{roles:S},async({u,b})=>{ rateLimit('2fa:'+u.id,10,600e3); need(b.confirm===true,'Confirm turning off two-factor login'); const r=await rowOf(u.id); need(r?.enabled,'Two-factor login is not on');
    const cn=totpCheck(b32dec(dec(key,r.secret_enc)),b.code); if(cn===null) throw new HttpErr(400,'That code is wrong or expired.');
    await db.query(`delete from admin_totp where user_id=$1`,[u.id]); await audit(null,u.id,u.role,'ADMIN_2FA_OFF','admin_totp',u.id); await sendEmail(db,{to:u.email||'admin',subject:'Two-factor login turned off',body:'Two-factor login was turned off for your SPX GYM OS admin account. If this was not you, change your password.'}); return {data:{ok:true}}; });
  R('GET','/api/admin/emails',{roles:S},async()=>({data:(await db.query(`select id,created_at,to_addr,subject,status from email_outbox order by id desc limit 50`)).rows}));
  R('GET','/api/admin/support/:id',{roles:S},async({params})=>{ need(/^[0-9a-f-]{36}$/i.test(params.id),'Not found'); const {rows:[r]}=await db.query(`select s.id,s.subject,s.body,s.status,s.created_at,g.name gym from support_requests s join gyms g on g.id=s.gym_id where s.id=$1`,[params.id]); if(!r) throw new HttpErr(404,'Not found'); return {data:r}; });
  // login check used by /api/login for super admins with two-factor on
  c.checkLoginCode=async(uid,code)=>{ const r=await rowOf(uid); if(!r?.enabled) return {needed:false}; rateLimit('2faL:'+uid,10,600e3); if(!code) return {needed:true,ok:false};
    const cn=totpCheck(b32dec(dec(key,r.secret_enc)),code); if(cn===null||(r.last_counter!==null&&cn<=Number(r.last_counter))) return {needed:true,ok:false,bad:true};
    await db.query(`update admin_totp set last_counter=$2 where user_id=$1`,[uid,cn]); return {needed:true,ok:true}; };
}
