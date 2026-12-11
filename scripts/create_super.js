// Creates (or resets) the platform Super Admin login. Run on the server by whoever installs it:
//   SUPER_EMAIL=you@example.com SUPER_PASSWORD='at least 12 chars' node scripts/create_super.js
// There is no sign-up page for super admins on purpose.
import crypto from 'crypto'; import path from 'path'; import {PGlite} from '@electric-sql/pglite'; import {hashPw} from '../db/seed.js';
const email=(process.env.SUPER_EMAIL||'').trim().toLowerCase(), pw=process.env.SUPER_PASSWORD||'';
if(!/^\S+@\S+\.\S+$/.test(email)||pw.length<12){ console.error('Set SUPER_EMAIL and SUPER_PASSWORD (12+ characters).'); process.exit(1); }
const dir=process.env.DATA_DIR||path.join(path.dirname(new URL(import.meta.url).pathname),'..','data');
const db=new PGlite(path.join(dir,'pg'));
const ex=(await db.query(`select id from auth.users where email=$1`,[email])).rows[0];
if(ex){ await db.query(`update auth.users set password_hash=$2 where id=$1`,[ex.id,hashPw(pw)]); await db.query(`update users set role='super_admin',gym_id=null where id=$1`,[ex.id]); }
else { const id=crypto.randomUUID(); await db.query(`insert into auth.users (id,email,password_hash) values ($1,$2,$3)`,[id,email,hashPw(pw)]); await db.query(`insert into users (id,gym_id,role,full_name,email) values ($1,null,'super_admin','Platform admin',$2)`,[id,email]); }
console.log('Super admin ready:',email); await db.close();
