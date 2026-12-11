// v2 Phase 1: automatic encrypted backup, retention, restore drill, wrong key refused.
import {spawn,execFileSync} from 'child_process'; import assert from 'assert'; import fs from 'fs'; import path from 'path';
const DIR='/tmp/spx-v2p1b-'+Date.now(), R2=DIR+'-restored', PORT=8192, BASE='http://127.0.0.1:'+PORT, KEY='test-backup-key-123';
const H={'x-requested-with':'spx','content-type':'application/json'}; const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let log=''; const srv=spawn('node',['server.js'],{env:{...process.env,PORT,DATA_DIR:DIR,SEED_TEST:'1',BACKUP_KEY:KEY,BACKUP_FIRST_MS:'1500',INTEGRATION_KEY:'test-only-key-0123456789'},stdio:['ignore','pipe','pipe']}); srv.stdout.on('data',d=>log+=d); srv.stderr.on('data',d=>log+=d);
for(let i=0;i<80&&!log.includes('SPX GYM OS on');i++) await sleep(500);
let pass=0,fail=0; const t=async(n,f)=>{ try{ await f(); console.log('PASS',n); pass++ }catch(e){ console.log('FAIL',n,'->',e.message); fail++ } };
const dir=path.join(DIR,'backups'); let file;
await t('An automatic backup appears on its own, encrypted (not a gzip file)',async()=>{ for(let i=0;i<30&&!(fs.existsSync(dir)&&fs.readdirSync(dir).some(x=>x.endsWith('.enc'))) ;i++) await sleep(500); const f=fs.readdirSync(dir).find(x=>x.endsWith('.enc')); assert(f,'no backup: '+log.slice(-300)); file=path.join(dir,f); const b=fs.readFileSync(file); assert.equal(b.subarray(0,5).toString(),'SPXE1'); assert.notEqual(b[0],0x1f,'looks like plain gzip'); assert(fs.existsSync(file+'.sha256')); assert(log.includes('(encrypted)')); });
await t('The backup does not contain readable data (no gym name in the file)',async()=>assert(!fs.readFileSync(file).includes('Demo Gym A')));
srv.kill(); await sleep(800);
await t('Restore with the right key works and the gym data is there',async()=>{ const out=execFileSync('node',['scripts/restore.js',file,R2],{env:{...process.env,BACKUP_KEY:KEY}}).toString(); assert(/gyms=2 members=3/.test(out),out); });
await t('Restore with a wrong key or no key is refused',async()=>{ for(const k of ['wrong-key','']){ let failed=false; try{ execFileSync('node',['scripts/restore.js',file,DIR+'-bad'+k.length],{env:{...process.env,BACKUP_KEY:k},stdio:'pipe'}); }catch(e){ failed=true; assert(/Wrong backup key|encrypted/.test(String(e.stderr)),String(e.stderr)); } assert(failed,'restore worked with key "'+k+'"'); } });
await t('A damaged file is refused',async()=>{ const b=fs.readFileSync(file); b[b.length-5]^=0xff; const bad=file+'.bad.enc'; fs.writeFileSync(bad,b); let failed=false; try{ execFileSync('node',['scripts/restore.js',bad,DIR+'-bad3'],{env:{...process.env,BACKUP_KEY:KEY},stdio:'pipe'}); }catch(e){ failed=true; } assert(failed); });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
