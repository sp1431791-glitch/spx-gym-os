// One-file gym backup the owner downloads and keeps. Restore with scripts/restore_gym_backup.mjs.
// Runs with the session's gym_id from the server, never from the browser.
export const TABLES = ['gym_branches','membership_plans','members','memberships','payments','attendance','attendance_events','messages','gym_messages','gym_config','gym_config_versions','integration_settings','automation_workflows','automation_logs','ai_tasks','member_devices','member_consents','notification_preferences','notifications','conversations','outbox','staff','support_requests','gym_install','member_counters','webhook_events','subscription_transactions','subscriptions','users','audit_logs'];

async function hasGymColumn(db, t){
  const r = await db.query(`select 1 from information_schema.columns where table_schema='public' and table_name=$1 and column_name='gym_id'`,[t]);
  return r.rows.length > 0;
}

export async function buildExport(db, gymId){
  const gym = (await db.query(`select * from gyms where id=$1`,[gymId])).rows[0];
  if(!gym) throw new Error('Gym not found');
  const tables = {}; const skipped = [];
  for(const t of TABLES){
    if(!(await hasGymColumn(db,t))){ skipped.push(t); continue; }
    const r = await db.query(`select * from ${t} where gym_id=$1`,[gymId]);
    tables[t] = r.rows;
  }
  const userIds = (tables.users||[]).map(u=>u.id);
  let authUsers = [];
  if(userIds.length) authUsers = (await db.query(`select id,email,password_hash from auth.users where id = any($1::uuid[])`,[userIds])).rows;
  return { format:'spx-gym-backup', version:1, exported_at:new Date().toISOString(), gym, tables, auth_users:authUsers, skipped_tables:skipped };
}

export function fileName(gym){
  const d = new Date(Date.now()+19800000).toISOString().slice(0,10);
  const safe = String(gym&&gym.name||'gym').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,30)||'gym';
  return `spx-backup-${safe}-${d}.json`;
}
