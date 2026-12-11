// Automatic daily backup with optional AES-256-GCM encryption (BACKUP_KEY) and retention. Backups on the same disk do NOT protect against losing the disk: copy them off the server.
import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const MAGIC=Buffer.from('SPXE1');
export function encryptBuf(buf,keyStr){ const key=crypto.scryptSync(keyStr,'spx-backup-v1',32); const iv=crypto.randomBytes(12); const c=crypto.createCipheriv('aes-256-gcm',key,iv); const e=Buffer.concat([c.update(buf),c.final()]); return Buffer.concat([MAGIC,iv,c.getAuthTag(),e]); }
export function decryptBuf(buf,keyStr){ if(!buf.subarray(0,5).equals(MAGIC)) throw new Error('Not an encrypted SPX backup'); const key=crypto.scryptSync(keyStr,'spx-backup-v1',32); const d=crypto.createDecipheriv('aes-256-gcm',key,buf.subarray(5,17)); d.setAuthTag(buf.subarray(17,33)); try{ return Buffer.concat([d.update(buf.subarray(33)),d.final()]); }catch{ throw new Error('Wrong backup key or damaged file'); } }
export async function makeBackup(db,dataDir,{key=process.env.BACKUP_KEY,keep=+process.env.BACKUP_KEEP||14}={}){
  const f=await db.dumpDataDir('gzip'); let buf=Buffer.from(await f.arrayBuffer());
  const dir=path.join(dataDir,'backups'); fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const name='spx-auto-'+new Date().toISOString().replace(/[:.]/g,'-')+(key?'.tgz.enc':'.tgz'); if(key) buf=encryptBuf(buf,key);
  const file=path.join(dir,name); fs.writeFileSync(file,buf,{mode:0o600}); fs.writeFileSync(file+'.sha256',crypto.createHash('sha256').update(buf).digest('hex')+'  '+name+'\n');
  const autos=fs.readdirSync(dir).filter(x=>x.startsWith('spx-auto-')&&!x.endsWith('.sha256')).sort(); for(const old of autos.slice(0,Math.max(0,autos.length-keep))){ fs.rmSync(path.join(dir,old)); fs.rmSync(path.join(dir,old+'.sha256'),{force:true}); }
  return {file:name,bytes:buf.length,encrypted:!!key};
}
export function startAutoBackup(db,dataDir,log=console){ if(process.env.AUTO_BACKUP==='0') return; const every=+process.env.BACKUP_CHECK_MS||3600e3; const dayOf=d=>new Date(d.getTime()+19800000).toISOString().slice(0,10);
  const tick=async()=>{ try{ const dir=path.join(dataDir,'backups'); const today=dayOf(new Date()); const have=fs.existsSync(dir)&&fs.readdirSync(dir).some(x=>x.startsWith('spx-auto-')&&!x.endsWith('.sha256')&&dayOf(fs.statSync(path.join(dir,x)).mtime)===today); if(!have||process.env.BACKUP_CHECK_MS){ if(!have){ const r=await makeBackup(db,dataDir); log.log('Auto backup:',r.file,r.bytes+' bytes',r.encrypted?'(encrypted)':'(NOT encrypted: set BACKUP_KEY)'); } } }catch(e){ log.error('Auto backup failed:',e.message); } };
  setTimeout(tick,+process.env.BACKUP_FIRST_MS||60e3).unref(); setInterval(tick,every).unref(); }
