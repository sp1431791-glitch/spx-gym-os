// Restore one gym from a backup file made by the app (GET /api/backup/export).
// Operator tool, run by hand, never from the app:
//   DATABASE_URL=postgres://... node scripts/restore_gym_backup.mjs --file spx-backup-x.json
//   node scripts/restore_gym_backup.mjs --file spx-backup-x.json --data-dir ./data
// Deletes that gym's current rows, then writes the file's rows back. Other gyms are untouched.
import fs from 'fs';
import path from 'path';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const file = arg('file');
if (!file || !fs.existsSync(file)) { console.error('Give --file <backup.json>'); process.exit(1); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
if (data.format !== 'spx-gym-backup' || !data.gym || !data.tables) { console.error('Not an SPX gym backup file'); process.exit(1); }

const ORDER = ['users','gym_branches','membership_plans','members','memberships','payments','attendance','attendance_events','messages','gym_messages','gym_config','gym_config_versions','integration_settings','automation_workflows','automation_logs','ai_tasks','member_devices','member_consents','notification_preferences','notifications','conversations','outbox','staff','support_requests','gym_install','member_counters','webhook_events','subscription_transactions','subscriptions','audit_logs','error_events'];

const url = process.env.DATABASE_URL || '';
let q, close, tx;
if (url) {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: url, ssl: url.includes('localhost') ? false : { rejectUnauthorized: false } });
  await c.connect();
  q = (s, p) => c.query(s, p); close = () => c.end();
  tx = async fn => { await c.query('begin'); try { const r = await fn(q); await c.query('commit'); return r; } catch (e) { await c.query('rollback'); throw e; } };
} else {
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = arg('data-dir') || process.env.DATA_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data');
  const db = new PGlite(path.join(dir, 'pg')); await db.waitReady;
  q = (s, p) => db.query(s, p); close = () => db.close();
  tx = async fn => { await db.exec('begin'); try { const r = await fn(q); await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; } };
}

const gymId = arg('gym-id') || data.gym.id;
const gym = { ...data.gym, id: gymId };
const tables = data.tables;
const counts = {};
const skipped = [];

const serialTables = new Set();
async function loadSerialTables() {
  for (const t of ORDER) {
    if (!liveTables.has(t)) continue;
    try {
      const r = await q(`select pg_get_serial_sequence($1,'id') as s`, [t]);
      if (r.rows[0] && r.rows[0].s) serialTables.add(t);
    } catch { }
  }
}

async function insertRows(t, rows) {
  if (!rows || !rows.length) return 0;
  if (serialTables.has(t)) rows = rows.map(r => { const c = { ...r }; delete c.id; return c; });
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
  const colSql = cols.map(c => '"' + c + '"').join(',');
  let n = 0;
  for (const r of rows) {
    const vals = cols.map(c => (r[c] === undefined ? null : r[c]));
    const ph = vals.map((_, i) => '$' + (i + 1)).join(',');
    await q(`insert into ${t} (${colSql}) values (${ph})`, vals);
    n++;
  }
  return n;
}

// schema facts first, outside the transaction: a query on a table this database does not have would abort it
const liveTables = new Set((await q(`select table_name from information_schema.tables where table_schema='public'`)).rows.map(r => r.table_name));
const hasGym = new Set((await q(`select table_name from information_schema.columns where table_schema='public' and column_name='gym_id'`)).rows.map(r => r.table_name));
await loadSerialTables();

await tx(async () => {
  // 1. the gym row itself
  const gcols = Object.keys(gym);
  const gvals = gcols.map(c => gym[c]);
  const exists = (await q(`select 1 from gyms where id=$1`, [gymId])).rows.length > 0;
  if (exists) {
    const set = gcols.filter(c => c !== 'id').map((c, i) => `"${c}"=$${i + 2}`).join(',');
    if (set) await q(`update gyms set ${set} where id=$1`, [gymId, ...gcols.filter(c => c !== 'id').map(c => gym[c])]);
  } else {
    await q(`insert into gyms (${gcols.map(c => '"' + c + '"').join(',')}) values (${gcols.map((_, i) => '$' + (i + 1)).join(',')})`, gvals);
  }
  // 2. logins for the gym's users (users rows point at these, so they go in first)
  if (data.auth_users && data.auth_users.length) {
    for (const a of data.auth_users) {
      await q(`insert into auth.users (id,email,password_hash) values ($1,$2,$3) on conflict (id) do update set email=excluded.email, password_hash=excluded.password_hash`, [a.id, a.email, a.password_hash]);
    }
    counts.auth_users = data.auth_users.length;
  }
  // 2. clear this gym's rows, children first (only tables that really have gym_id)
  for (const t of [...ORDER].reverse()) {
    if (!hasGym.has(t)) continue;
    await q(`delete from ${t} where gym_id=$1`, [gymId]);
  }
  // 3. this is an owner restore of his own records: the money guard would otherwise refuse paid rows
  await q(`select set_config('app.manual_entry','on',true)`);
  // 3. write the file back, parents first
  for (const t of ORDER) {
    if (!tables[t] || !hasGym.has(t) || !liveTables.has(t)) { skipped.push(t); continue; }
    counts[t] = await insertRows(t, tables[t]);
  }
});

console.log('restored gym', gymId, gym.name);
console.log(Object.entries(counts).filter(([, n]) => n > 0).map(([t, n]) => t + ':' + n).join('  ') || 'no rows in the file');
if (skipped.length) console.log('tables missing from the file:', skipped.join(','));
await close();
