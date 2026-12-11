// Seeds the SYROX Fitness demo gym with realistic Lucknow data: plans, members, memberships,
// payments, visits and member messages. It prints SQL, so it needs no database driver:
//
//   node scripts/seed_syrox_demo.mjs > /tmp/syrox-demo.sql
//   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f /tmp/syrox-demo.sql
//
// Re-running is safe: it clears the demo gym's members, plans, payments, visits, messages and demo
// links, then writes them again. The gym row and its owner login are kept.
// Usage: node scripts/seed_syrox_demo.mjs [gym-id]
import crypto from 'crypto';

const GYM = process.argv[2] || '448c6dda-50a5-4b96-8ff4-40dfa030c9c4';
const TODAY = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dayNum = d => Date.parse(d + 'T00:00:00Z') / 86400000;

// Deterministic pseudo-random, so the demo looks the same every time it is rebuilt.
let seed = 20261211;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = a => a[Math.floor(rnd() * a.length)];
const q = v => v == null ? 'null' : "'" + String(v).replace(/'/g, "''") + "'";
const uid = () => crypto.randomUUID();
const hashPw = pw => { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); };
const clampToday = d => d > TODAY ? TODAY : d;
const at = (day, hh, mm) => `${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`;

const PLANS = [
  { key: 'M', name: 'Monthly', days: 30, paise: 120000 },
  { key: 'Q', name: 'Quarterly', days: 90, paise: 320000 },
  { key: 'H', name: 'Half yearly', days: 180, paise: 580000 },
  { key: 'Y', name: 'Yearly', days: 365, paise: 950000 },
  { key: 'PT', name: 'Personal training (monthly)', days: 30, paise: 450000 }
];
for (const p of PLANS) p.id = uid();
const planOf = k => PLANS.find(p => p.key === k);

// name, plan, category: paid | expiring | overdue | partial | paused | new
const PEOPLE = [
  ['Aarav Verma', 'M', 'paid'],
  ['Priya Singh', 'M', 'paid'],
  ['Rohit Yadav', 'Q', 'paid'],
  ['Sneha Gupta', 'M', 'paid'],
  ['Imran Khan', 'M', 'paid'],
  ['Anjali Mishra', 'M', 'paid'],
  ['Vikas Pandey', 'H', 'paid'],
  ['Neha Tripathi', 'M', 'paid'],
  ['Saurabh Jain', 'M', 'paid'],
  ['Kavita Rawat', 'M', 'paid'],
  ['Deepak Chauhan', 'PT', 'paid'],
  ['Ritu Srivastava', 'Q', 'paid'],
  ['Aditya Srivastava', 'Y', 'paid'],
  ['Pooja Tiwari', 'M', 'paid'],
  ['Mohd Faizan', 'M', 'paid'],
  ['Shreya Agarwal', 'M', 'paid'],
  ['Nitin Kashyap', 'M', 'expiring'],
  ['Aarti Verma', 'M', 'expiring'],
  ['Sumit Kanojiya', 'M', 'expiring'],
  ['Ayesha Siddiqui', 'M', 'expiring'],
  ['Rajat Bhardwaj', 'Q', 'expiring'],
  ['Meenakshi Awasthi', 'M', 'expiring'],
  ['Harsh Vardhan Singh', 'M', 'pending'],
  ['Sana Parveen', 'M', 'pending'],
  ['Ankit Maurya', 'Q', 'pending'],
  ['Divya Shukla', 'M', 'pending'],
  ['Rahul Nigam', 'M', 'pending'],
  ['Shalini Dubey', 'M', 'overdue'],
  ['Arif Ansari', 'M', 'overdue'],
  ['Gaurav Sahu', 'M', 'overdue'],
  ['Preeti Bajpai', 'M', 'overdue'],
  ['Manish Chaudhary', 'M', 'partial'],
  ['Zoya Khan', 'M', 'partial'],
  ['Tarun Lodhi', 'M', 'paused'],
  ['Sunita Devi', 'M', 'paused'],
  ['Kunal Kapoor', 'M', 'new']
];

// Mobile numbers: real Indian shape, varied prefixes, no repeats.
const seen = new Set();
const phone = () => {
  for (;;) {
    const p = String(int(6, 9)) + String(int(0, 9)) + String(int(0, 9)) + String(int(1000000, 9999999));
    if (seen.has(p)) continue;
    seen.add(p); return '+91' + p;
  }
};

const members = [];
PEOPLE.forEach(([name, planKey, cat], i) => {
  const plan = planOf(planKey);
  // A cycle always starts in the past and runs to the plan length, so nobody "joined" in the future.
  let start, end;
  if (cat === 'paid') {
    // A dozen of them renewed in the last ten days, so this month's collection is a real number.
    const back = i < 12 ? int(1, 9) : int(1, Math.min(plan.days - 1, 200));
    start = addDays(TODAY, -back); end = addDays(start, plan.days);
  }
  else if (cat === 'expiring') { end = addDays(TODAY, int(0, 6)); start = addDays(end, -plan.days); }
  else if (cat === 'pending') { start = addDays(TODAY, -int(3, 25)); end = addDays(start, plan.days); }
  else if (cat === 'overdue') { end = addDays(TODAY, -int(2, 18)); start = addDays(end, -plan.days); }
  else if (cat === 'partial') { end = addDays(TODAY, int(10, 20)); start = addDays(end, -plan.days); }
  else if (cat === 'paused') { end = addDays(TODAY, -int(8, 18)); start = addDays(end, -plan.days); }
  else { start = addDays(TODAY, -3); end = addDays(start, plan.days); }
  const prevStart = addDays(start, -plan.days - int(0, 4));
  const hasPrev = rnd() < 0.55 && prevStart >= '2026-04-15';
  const joined = hasPrev ? addDays(prevStart, -int(0, 3)) : addDays(start, -int(0, 20));
  members.push({
    id: uid(), code: 'SYX-' + String(i + 1).padStart(4, '0'), name, phone: phone(),
    plan, cat, joined, status: cat === 'paused' ? 'paused' : 'active',
    hasPrev, prevStart, start, end
  });
});

// Current cycle, plus the cycle before it for people who have been coming a while. Every paid
// cycle carries a receipt, so the collection history and the receipt list both look real.
let receipt = 0;
const receipts = () => 'RC-2026-' + String(++receipt).padStart(5, '0');
const payMethods = ['upi_manual', 'upi_manual', 'upi_manual', 'cash', 'cash', 'card'];
const payments = [];
const memberships = [];

for (const m of members) {
  if (m.hasPrev) {
    const prev = { id: uid(), start: m.prevStart, end: addDays(m.start, -1), fee: m.plan.paise, status: 'expired' };
    memberships.push({ id: prev.id, member: m.id, plan: m.plan.id, start: prev.start, end: prev.end, fee: prev.fee, status: 'expired' });
    payments.push({ id: uid(), member: m.id, membership: prev.id, amount: prev.fee, method: pick(payMethods), paid_at: at(clampToday(addDays(prev.start, int(0, 2))), int(10, 20), int(0, 59)), receipt_no: receipts() });
  }
  const cur = { id: uid(), start: m.start, end: m.end, fee: m.plan.paise, status: m.cat === 'paused' ? 'paused' : 'active' };
  memberships.push({ id: cur.id, member: m.id, plan: m.plan.id, start: cur.start, end: cur.end, fee: cur.fee, status: cur.status });
  // Money: everyone paid except the overdue group, who owe the whole cycle, and the partial pair.
  if (m.cat === 'overdue' || m.cat === 'pending') continue;
  const amount = m.cat === 'partial' ? Math.round(cur.fee / 2) : cur.fee;
  const paidDay = clampToday(addDays(cur.start, int(0, 2)));
  payments.push({ id: uid(), member: m.id, membership: cur.id, amount, method: pick(payMethods), paid_at: at(paidDay, int(10, 20), int(0, 59)), receipt_no: receipts() });
}

// Visits: morning and evening batches on most days, and four people who have stopped coming.
const absentDays = new Map([[0, 12], [3, 9], [8, 16], [17, 10]]);
const visits = [];
const todayInside = [1, 4, 9];
const todayVisit = new Set([1, 2, 4, 5, 9, 11, 12, 14, 15, 16, 18, 25, 26, 30]);

members.forEach((m, i) => {
  if (m.status !== 'active') return;
  const lastDay = Math.min(dayNum(m.end), dayNum(TODAY));
  const firstDay = Math.max(dayNum(m.joined), dayNum(TODAY) - 24);
  const rate = 0.45 + ((i * 7) % 30) / 100;
  for (let d = firstDay; d <= lastDay; d += 1) {
    const day = new Date(d * 86400000).toISOString().slice(0, 10);
    const ago = dayNum(TODAY) - d;
    if (absentDays.has(i) && ago <= absentDays.get(i)) continue;
    if (day === TODAY) { if (!todayVisit.has(i)) continue; }
    else if (rnd() > rate) continue;
    if (day !== TODAY && new Date(d * 86400000).getUTCDay() === 0 && i % 3 === 0) continue;
    const morning = i % 5 === 0 || i % 7 === 2;
    const inAt = at(day, morning ? int(6, 8) : int(18, 21), int(0, 59));
    const open = day === TODAY && todayInside.includes(i);
    const outAt = open ? null : new Date(Date.parse(inAt) + int(45, 100) * 60000).toISOString();
    visits.push({ member: m.id, day, inAt, outAt, source: i % 11 === 0 ? 'manual' : 'qr' });
  }
});

// Member app logins: the demo member (Ritu Srivastava) and one more. Passwords are random and
// are never printed; the demo link is how anyone gets in.
const demoMember = members.find(m => m.name === 'Ritu Srivastava');
const otherMember = members.find(m => m.name === 'Aarav Verma');
const memberLogins = [
  { member: demoMember, email: 'ritu.demo@spxgym.in' },
  { member: otherMember, email: 'aarav.demo@spxgym.in' }
].map(x => ({ ...x, id: uid(), hash: hashPw(crypto.randomBytes(18).toString('hex')) }));

const OWNER = `(select id from users where gym_id=${q(GYM)} and role='owner' order by created_at limit 1)`;
const out = [];
const push = s => out.push(s);
// One statement per 100 rows: a remote database pays a round trip per statement, so batched inserts
// take seconds instead of minutes.
const insertAll = (table, cols, rows) => {
  for (let i = 0; i < rows.length; i += 100) push(`insert into ${table} (${cols}) values\n  ` + rows.slice(i, i + 100).join(',\n  ') + ';');
};

push('-- SYROX Fitness demo data, generated by scripts/seed_syrox_demo.mjs on ' + TODAY);
push('begin;');
push("select set_config('app.manual_entry','on',true);");
push(`update gyms set name='SYROX Fitness', city='Lucknow', address='Gomti Nagar, Lucknow, Uttar Pradesh', owner_phone='+919621080099', absent_days=7, member_prefix='SYX' where id=${q(GYM)};`);
for (const t of ['demo_links', 'notifications', 'notification_preferences', 'gym_messages', 'member_consents', 'payments', 'attendance_events', 'attendance', 'memberships', 'members', 'membership_plans', 'audit_logs'])
  push(`delete from ${t} where gym_id=${q(GYM)};`);
push(`create temp table _old_mu as select id from users where gym_id=${q(GYM)} and role='member';`);
push(`delete from users where id in (select id from _old_mu);`);
push(`delete from auth.users where id in (select id from _old_mu);`);

push('-- Plans: monthly 1200, quarterly 3200, half yearly 5800, yearly 9500, personal training 4500');
insertAll('membership_plans', 'id,gym_id,name,duration_days,price_paise',
  PLANS.map(p => `(${q(p.id)},${q(GYM)},${q(p.name)},${p.days},${p.paise})`));

insertAll('members', 'id,gym_id,member_code,full_name,whatsapp_number,joined_on,status,created_at',
  members.map(m => `(${q(m.id)},${q(GYM)},${q(m.code)},${q(m.name)},${q(m.phone)},${q(m.joined)},${q(m.status)},${q(at(m.joined, 10, int(0, 59)))})`));

insertAll('memberships', 'id,gym_id,member_id,plan_id,start_date,end_date,fee_paise,status',
  memberships.map(x => `(${q(x.id)},${q(GYM)},${q(x.member)},${q(x.plan)},${q(x.start)},${q(x.end)},${x.fee},${q(x.status)})`));

payments.sort((a, b) => Date.parse(a.paid_at) - Date.parse(b.paid_at));
insertAll('payments', 'id,gym_id,member_id,membership_id,amount_paise,method,status,paid_at,created_at,receipt_no,created_by',
  payments.map(p => `(${q(p.id)},${q(GYM)},${q(p.member)},${q(p.membership)},${p.amount},${q(p.method)},'paid',${q(p.paid_at)},${q(p.paid_at)},${q(p.receipt_no)},${OWNER})`));

insertAll('attendance', 'gym_id,member_id,visit_date,check_in_at,check_out_at,source',
  visits.map(v => `(${q(GYM)},${q(v.member)},${q(v.day)},${q(v.inAt)},${v.outAt ? q(v.outAt) : 'null'},${q(v.source)})`));

for (const l of memberLogins) {
  push(`insert into auth.users (id,email,password_hash) values (${q(l.id)},${q(l.email)},${q(l.hash)});`);
  push(`insert into users (id,gym_id,role,full_name,email) values (${q(l.id)},${q(GYM)},'member',${q(l.member.name)},${q(l.email)});`);
  push(`update members set user_id=${q(l.id)} where id=${q(l.member.id)};`);
}

const notice = ['New batch timings', 'Morning batch is 6:00 to 9:00 and evening 6:00 to 9:30. On Sunday the floor stays open till 12 only.'];
const msgRows = members.map(m => `(${q(GYM)},${q(m.id)},${q(notice[0])},${q(notice[1])},${OWNER},${q(at(addDays(TODAY, -6), 19, 20))},null)`);
msgRows.push(`(${q(GYM)},${q(demoMember.id)},'Fee receipt','Your receipt for this month is in the app under Payments. Thank you.',${OWNER},${q(at(addDays(TODAY, -2), 11, 5))},${q(at(addDays(TODAY, -2), 11, 40))})`);
insertAll('gym_messages', 'gym_id,member_id,title,body,created_by,created_at,read_at', msgRows);

insertAll('member_consents', 'gym_id,member_id,kind,granted,policy_version', [
  `(${q(GYM)},${q(demoMember.id)},'whatsapp',true,'2026-12')`,
  `(${q(GYM)},${q(demoMember.id)},'data_processing',true,'2026-12')`,
  `(${q(GYM)},${q(demoMember.id)},'location',false,'2026-12')`
]);

push('commit;');
push(`-- ${members.length} members, ${memberships.length} memberships, ${payments.length} payments, ${visits.length} visits; demo member ${demoMember.code}`);

process.stdout.write(out.join('\n') + '\n');
