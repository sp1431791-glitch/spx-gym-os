// Restore a backup into a NEW, empty data folder. It never overwrites an existing database.
// Usage: node scripts/restore.js <backup.tgz> <NEW_DATA_DIR>
// Then copy session.secret from the old folder (or users must log in again) and start the server with DATA_DIR=<NEW_DATA_DIR>.
import {PGlite} from '@electric-sql/pglite'; import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const [file,dir]=process.argv.slice(2); if(!file||!dir){ console.error('Usage: node scripts/restore.js <backup.tgz> <NEW_DATA_DIR>'); process.exit(2); }
if(fs.existsSync(path.join(dir,'pg'))){ console.error('Refusing: '+dir+'/pg already exists. Choose an empty folder.'); process.exit(1); }
import {decryptBuf} from '../backups.js';
let buf=fs.readFileSync(file); if(fs.existsSync(file+'.sha256')){ const want=fs.readFileSync(file+'.sha256','utf8').split(' ')[0]; const got=crypto.createHash('sha256').update(buf).digest('hex'); if(want!==got){ console.error('Checksum does not match. The backup file is damaged.'); process.exit(1); } console.log('Checksum OK'); }
fs.mkdirSync(dir,{recursive:true});
if(file.endsWith('.enc')){ if(!process.env.BACKUP_KEY){ console.error('This backup is encrypted. Set BACKUP_KEY.'); process.exit(1); } try{ buf=decryptBuf(buf,process.env.BACKUP_KEY); }catch(e){ console.error(e.message); process.exit(1); } }
const db=new PGlite(path.join(dir,'pg'),{loadDataDir:new Blob([buf])});
const c=async t=>(await db.query(`select count(*)::int c from ${t}`)).rows[0].c;
console.log(`Restored: gyms=${await c('gyms')} members=${await c('members')} payments=${await c('payments')} audit_logs=${await c('audit_logs')}`); await db.close();
