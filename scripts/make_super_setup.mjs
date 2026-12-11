// Creates the single Super Admin account with NO usable password and prints a one-time setup link.
// Run by the operator, never from the app:  SUPER_EMAIL=owner@example.com node scripts/make_super_setup.mjs
// Works on the hosted Postgres (DATABASE_URL) and on a local PGlite DATA_DIR.
import crypto from 'crypto';
import path from 'path';

const ADMIN_PATH = '/ops-9c4d7b1e6a2f';
const BASE = process.env.PUBLIC_BASE || 'https://spx-gym-os.onrender.com';
const email = String(process.env.SUPER_EMAIL || process.argv[2] || '').trim().toLowerCase();
if (!/^\S+@\S+\.\S+$/.test(email)) { console.error('Set SUPER_EMAIL to a real email address.'); process.exit(1); }

const url = process.env.DATABASE_URL || '';
let q, close;
if (url) {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: url, ssl: url.includes('localhost') ? false : { rejectUnauthorized: false } });
  await c.connect(); q = (s, p) => c.query(s, p); close = () => c.end();
} else {
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.DATA_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data');
  const db = new PGlite(path.join(dir, 'pg')); await db.waitReady;
  q = (s, p) => db.query(s, p); close = () => db.close();
}

const tok = crypto.randomBytes(32).toString('base64url');
const hash = crypto.createHash('sha256').update(tok).digest('hex');
const exp = new Date(Date.now() + 24 * 60 * 60 * 1000);

const { rows: [ex] } = await q(`select u.id from users u where lower(u.email)=$1`, [email]);
let uid = ex && ex.id;
if (uid) {
  await q(`update auth.users set password_hash = null where id=$1`, [uid]);
  await q(`update users set role='super_admin', gym_id=null where id=$1`, [uid]);
  await q(`delete from admin_totp where user_id=$1`, [uid]).catch(() => {});
} else {
  uid = crypto.randomUUID();
  await q(`insert into auth.users (id,email,password_hash) values ($1,$2,null)`, [uid, email]);
  await q(`insert into users (id,gym_id,role,full_name,email) values ($1,null,'super_admin','Platform admin',$2)`, [uid, email]);
}
await q(`update admin_setup_tokens set used_at = now() where user_id=$1 and used_at is null`, [uid]);
await q(`insert into admin_setup_tokens (user_id, token_hash, expires_at) values ($1,$2,$3)`, [uid, hash, exp.toISOString()]);

console.log('super admin:', email, uid);
console.log('setup link :', BASE + ADMIN_PATH + '/#/setup/' + tok);
console.log('expires    :', exp.toISOString(), '(IST ' + exp.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ')');
console.log('the link works once and stops after the password is saved; issuing another kills this one');
await close();
