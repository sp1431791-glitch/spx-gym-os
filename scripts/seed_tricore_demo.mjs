// Creates the Tricore demo gym in the platform database with demo data.
// Only facts from their signboard are used: name "TRICORE / Unisex Fitness Hub",
// tagline "Shape Your Perfect Body", phone 7233940165. No address, timings or
// real rates are invented - those fields are left empty for the owner to fill.
// Plan prices below are SAMPLE numbers so the fee screens have something to show.
// Safe to re-run: it does nothing if the gym already exists.
//   node scripts/seed_tricore_demo.mjs [password]
import crypto from 'crypto';
import fs from 'fs';
import pg from 'pg';
import { hashPw } from '../db/seed.js';

const url = fs.readFileSync('/tmp/neon_url.txt', 'utf8').trim();
const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await c.connect();

const GYM_NAME = 'Tricore Fitness Hub (Demo)';
const OWNER_EMAIL = 'tricore.demo@spxgym.in';
const OWNER_PW = process.argv[2] || 'TricoreDemo1234!';

const ex = (await c.query(`select id from gyms where name=$1`, [GYM_NAME])).rows[0];
if (ex) {
  console.log('already exists:', GYM_NAME, ex.id);
  await c.end();
  process.exit(0);
}

const gid = crypto.randomUUID();
const uid = crypto.randomUUID();
const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);

await c.query('begin');
await c.query("select set_config('app.manual_entry','on',true)");
try {
  await c.query(
    `insert into gyms (id,name,city,address,status,owner_phone,working_hours)
     values ($1,$2,$3,$4,'trial',$5,$6)`,
    [gid, GYM_NAME, null, null, '+917233940165', JSON.stringify({})]
  );
  await c.query(`insert into gym_config (gym_id,brand,flags,limits,version) values ($1,$2,'{}','{"members":100}',1)`,
    [gid, JSON.stringify({ name: 'Tricore Fitness Hub', tagline: 'Shape Your Perfect Body', theme: 'dark' })]);
  await c.query(`insert into auth.users (id,email,password_hash) values ($1,$2,$3)`,
    [uid, OWNER_EMAIL, hashPw(OWNER_PW)]);
  await c.query(`insert into users (id,gym_id,role,full_name,email) values ($1,$2,'owner',$3,$4)`,
    [uid, gid, 'Tricore Fitness Hub', OWNER_EMAIL]);
  await c.query(
    `insert into subscriptions (gym_id,plan,price_paise,status,trial_ends_at)
     values ($1,'pro',(select price_paise from platform_plans where code='pro'),'trial',now()+interval '30 days')`,
    [gid]
  );

  // SAMPLE prices, only so the fee screens have numbers. The owner sets his real rates.
  const plans = [
    ['Monthly', 30, 120000],
    ['Quarterly', 90, 300000],
    ['Half yearly', 180, 540000],
  ];
  const planIds = {};
  for (const [name, days, paise] of plans) {
    const id = crypto.randomUUID();
    planIds[name] = { id, days, paise };
    await c.query(`insert into membership_plans (id,gym_id,name,duration_days,price_paise) values ($1,$2,$3,$4,$5)`,
      [id, gid, name, days, paise]);
  }

  // 12 members. state: paid / overdue / due_future / never
  const people = [
    ['Aakash Verma', '9876502001', 'Monthly', 40, 'paid', 'upi_manual'],
    ['Pooja Singh', '9876502002', 'Monthly', 33, 'paid', 'cash'],
    ['Rahul Yadav', '9876502003', 'Quarterly', 65, 'paid', 'upi_manual'],
    ['Sneha Agarwal', '9876502004', 'Monthly', 26, 'overdue', null],
    ['Imran Qureshi', '9876502005', 'Monthly', 24, 'paid', 'cash'],
    ['Anjali Mishra', '9876502006', 'Monthly', 20, 'overdue', null],
    ['Vikas Chaudhary', '9876502007', 'Half yearly', 80, 'paid', 'cash'],
    ['Neha Tripathi', '9876502008', 'Monthly', 16, 'paid', 'upi_manual'],
    ['Saurabh Jain', '9876502009', 'Monthly', 12, 'due_future', null],
    ['Kavita Rawat', '9876502010', 'Monthly', 8, 'due_future', null],
    ['Deepak Chauhan', '9876502011', 'Monthly', 4, 'paid', 'cash'],
    ['Ritu Srivastava', '9876502012', 'Quarterly', 2, 'never', null],
  ];

  let n = 0;
  for (const [name, phone, plan, daysAgo, state, method] of people) {
    n += 1;
    const mid = crypto.randomUUID();
    const code = 'TRI-' + String(n).padStart(4, '0');
    const p = planIds[plan];
    const start = new Date(Date.parse(today) - daysAgo * 86400000).toISOString().slice(0, 10);
    const end = new Date(Date.parse(start) + p.days * 86400000).toISOString().slice(0, 10);
    await c.query(
      `insert into members (id,gym_id,member_code,full_name,whatsapp_number,joined_on,status,notes)
       values ($1,$2,$3,$4,$5,$6,'active','')`,
      [mid, gid, code, name, '+91' + phone, start]
    );
    const msid = crypto.randomUUID();
    await c.query(
      `insert into memberships (id,gym_id,member_id,plan_id,start_date,end_date,fee_paise,status)
       values ($1,$2,$3,$4,$5,$6,$7,'active')`,
      [msid, gid, mid, p.id, start, end, p.paise]
    );
    if (state === 'paid') {
      await c.query(
        `insert into payments (gym_id,member_id,membership_id,amount_paise,method,status,paid_at,receipt_no,created_by)
         values ($1,$2,$3,$4,$5,'paid',now()-($6||' days')::interval,$7,$8)`,
        [gid, mid, msid, p.paise, method, String(Math.max(daysAgo - 1, 1)), 'TRI-R' + String(n).padStart(4, '0'), uid]
      );
    }
    // Two weeks of evening attendance. Two members stopped coming early on, one never came.
    if (state !== 'never') {
      const lastDay = (n === 9 || n === 10) ? 11 : 14; // n=9,10 stopped coming ~11 days ago
      for (let d = 1; d <= lastDay; d += 1) {
        if ((n + d) % 3 === 0) continue;
        const day = new Date(Date.parse(today) - d * 86400000).toISOString().slice(0, 10);
        const inH = 18 + (n % 3);
        const checkIn = `${day}T${String(inH).padStart(2, '0')}:${String((n * 7) % 60).padStart(2, '0')}:00+05:30`;
        const checkOut = new Date(Date.parse(checkIn) + (55 + (n % 4) * 5) * 60000).toISOString();
        await c.query(
          `insert into attendance (gym_id,member_id,visit_date,check_in_at,check_out_at,source)
           values ($1,$2,$3,$4,$5,'qr')`,
          [gid, mid, day, checkIn, checkOut]
        );
        await c.query(
          `insert into attendance_events (gym_id,member_id,source,kind,occurred_at,device_event_id)
           values ($1,$2,'qr','scan',$3,$4)`,
          [gid, mid, checkIn, 'demo-' + mid + '-' + day]
        );
      }
    }
  }
  await c.query('commit');
  console.log(JSON.stringify({ gym: GYM_NAME, id: gid, owner_email: OWNER_EMAIL, owner_password: OWNER_PW, members: n }, null, 1));
} catch (e) {
  await c.query('rollback');
  console.error('failed:', e.message);
  process.exitCode = 1;
}
await c.end();
