// Database opener. Two modes:
//   local  (no DATABASE_URL): PGlite, a real Postgres compiled to WASM, data in DATA_DIR/pg.
//   cloud  (DATABASE_URL set): a normal Postgres server (Neon), through the pg driver.
// Both expose the same small surface the app uses: query, exec, transaction(fn) with tx.query/tx.exec.
import path from 'path'; import crypto from 'crypto';

// PGlite reports affectedRows; node-postgres reports rowCount. Give callers affectedRows too.
const norm=res=>{ if(res&&res.affectedRows===undefined&&typeof res.rowCount==='number') res.affectedRows=res.rowCount; return res; };
const q=(c,sql,params)=>c.query(sql,params).then(norm);
function wrapPg(pool){
  return {
    kind:'pg',
    query:(sql,params)=>q(pool,sql,params),
    exec:(sql)=>q(pool,sql),
    transaction:async fn=>{
      const c=await pool.connect();
      try{
        await c.query('begin');
        const out=await fn({query:(s,p)=>q(c,s,p),exec:s=>q(c,s)});
        await c.query('commit');
        return out;
      }catch(e){
        try{ await c.query('rollback'); }catch{}
        throw e;
      }finally{ c.release(); }
    },
    close:()=>pool.end(),
  };
}

export async function openDb({dataDir,url=process.env.DATABASE_URL}={}){
  if(url){
    const {default:pg}=await import('pg');
    if(process.env.PG_DB_PER_DIR==='1'){
      // Test mode: one database per DATA_DIR, so two servers in one test cannot wipe each other.
      const name='spx_'+crypto.createHash('sha1').update(String(dataDir)).digest('hex').slice(0,12);
      const base=new URL(url);
      const admin=new pg.Client({connectionString:url});
      await admin.connect();
      try{ await admin.query(`create database ${name}`); }catch(e){ if(!/already exists/.test(e.message)) throw e; }
      await admin.end();
      base.pathname='/'+name; url=base.toString();
    }
    // Return date and timestamp columns as plain strings, exactly like PGlite does.
    // Without this the driver turns them into JS Dates and a date shifts a day for IST.
    pg.types.setTypeParser(1082,v=>v);
    pg.types.setTypeParser(1114,v=>v);
    pg.types.setTypeParser(1184,v=>v);
    const pool=new pg.Pool({connectionString:url,max:+(process.env.PG_POOL_MAX||20),idleTimeoutMillis:30000,connectionTimeoutMillis:15000});
    pool.on('error',e=>console.error('pg pool error',e.message));
    const db=wrapPg(pool);
    if(process.env.PG_RESET==='1'){
      // Test mode: start from empty schemas so a fresh run behaves like a fresh database.
      await db.exec(`drop schema if exists public cascade; drop schema if exists auth cascade; create schema public; create schema auth;`);
    }
    return {db,kind:'pg'};
  }
  const {PGlite}=await import('@electric-sql/pglite');
  const p=new PGlite(path.join(dataDir,'pg'));
  const db={
    kind:'pglite',
    query:(sql,params)=>p.query(sql,params),
    exec:(sql)=>p.exec(sql),
    transaction:fn=>p.transaction(fn),
    dumpDataDir:fmt=>p.dumpDataDir(fmt),
    close:()=>p.close(),
  };
  return {db,kind:'pglite'};
}
