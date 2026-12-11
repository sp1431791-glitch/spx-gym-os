// Offline backup. Stop the server first (the database allows one process at a time), or use Super Admin > Make backup now.
// Usage: node scripts/backup.js <DATA_DIR> <out.tgz>
import {PGlite} from '@electric-sql/pglite'; import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
const [dir,out]=process.argv.slice(2); if(!dir||!out){ console.error('Usage: node scripts/backup.js <DATA_DIR> <out.tgz>'); process.exit(2); }
const db=new PGlite(path.join(dir,'pg')); const f=await db.dumpDataDir('gzip'); const buf=Buffer.from(await f.arrayBuffer());
fs.writeFileSync(out,buf,{mode:0o600}); fs.writeFileSync(out+'.sha256',crypto.createHash('sha256').update(buf).digest('hex')+'  '+path.basename(out)+'\n');
const n=(await db.query('select count(*)::int c from members')).rows[0].c; console.log(`Backup written: ${out} (${buf.length} bytes, ${n} members). Checksum in ${out}.sha256`); await db.close();
