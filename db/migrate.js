// Numbered migrations: db/migrations/NNN_name.sql run once, in order, on every start (new or existing database).
import fs from 'fs';
export async function migrate(db){
  await db.exec(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
  const dir=new URL('./migrations/',import.meta.url);
  const files=fs.readdirSync(dir).filter(f=>/^\d{3}_.+\.sql$/.test(f)).sort();
  const done=new Set((await db.query(`select name from schema_migrations`)).rows.map(r=>r.name));
  const ran=[];
  for(const f of files){ if(done.has(f)) continue;
    const sql=fs.readFileSync(new URL(f,dir),'utf8');
    await db.transaction(async tx=>{ await tx.exec(sql); await tx.query(`insert into schema_migrations(name) values ($1)`,[f]); });
    ran.push(f); }
  return ran;
}
