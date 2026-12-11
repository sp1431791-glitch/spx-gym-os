// Lost your authenticator app? Run this on the server with the server STOPPED. It turns off two-factor login for one admin email.
// Usage: node scripts/reset_2fa.js <DATA_DIR> <admin-email>
// On the cloud database (DATABASE_URL set) the DATA_DIR argument is ignored.
import path from 'path';
const [dir,email]=process.argv.slice(2); if(!dir||!email){ console.error('Usage: node scripts/reset_2fa.js <DATA_DIR> <admin-email>'); process.exit(2); }
const {openDb}=await import('../db/pgshim.js');
const {db}=await openDb({dataDir:dir||process.env.DATA_DIR||path.join(process.cwd(),'data')});
const r=await db.query(`delete from admin_totp where user_id=(select id from auth.users where email=lower($1)) returning user_id`,[email]);
console.log(r.rows.length?'Two-factor login turned off for '+email+'. Log in with the password, then turn it on again.':'No two-factor login was set for '+email);
await db.close();
