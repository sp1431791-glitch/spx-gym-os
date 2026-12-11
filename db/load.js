import fs from 'fs';
export async function loadSchema(db){
  for (const f of ['00_auth_stub','01_schema','02_rls','04_grants','05_payments_guard','06_phase4','07_phase6','08_custom_fee','09_errors','10_rls_perf']) {
    const sql = fs.readFileSync(new URL(`./${f}.sql`, import.meta.url),'utf8');
    try { await db.exec(sql); } catch(e){ throw new Error(f+': '+e.message); }
  }
}
