import fs from 'fs';
export async function loadSchema(db){
  for (const f of ['00_auth_stub','01_schema','02_rls','04_grants','05_payments_guard','06_phase4','07_phase6','08_custom_fee','09_errors','10_rls_perf']) {
    const sql = fs.readFileSync(new URL(`./${f}.sql`, import.meta.url),'utf8');
    try { await db.exec(sql); } catch(e){ throw new Error(f+': '+e.message); }
  }

  // A hosted Postgres (Neon, Render, RDS) connects as an ordinary login role, not a superuser.
  // That login must be a member of "authenticated" before the app can SET ROLE authenticated for
  // row-level security. Without this, every logged-in screen fails with 403 on a fresh cloud DB.
  // On PGlite and superuser logins these grants are harmless no-ops.
  for (const role of ['authenticated','anon']) {
    try { await db.exec(`grant ${role} to current_user`); }
    catch(e){ console.log(`note: could not grant ${role} to the login role: ${e.message}`); }
  }
}
