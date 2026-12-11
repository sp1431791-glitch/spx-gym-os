// v2 Phase 3: fees (who paid, who is pending, how much, how late) and in-app messages from the gym.
// No sending service is called from this file. The WhatsApp reminder is a wa.me link the owner taps himself.

// One row per member with their latest membership, the fee for it, and what has actually been paid against it.
export const FEE_SQL = `
select m.id as member_id, m.full_name, m.member_code, m.whatsapp_number, m.status as member_status,
  ms.id as membership_id, ms.start_date, ms.end_date, ms.fee_paise, ms.status as ms_status, pl.name as plan_name,
  coalesce((select sum(p.amount_paise)::int from payments p
    where p.member_id = m.id and p.status = 'paid'
      and (p.membership_id = ms.id
        or (p.membership_id is null and ms.id is not null
            and (p.paid_at at time zone 'Asia/Kolkata')::date >= ms.start_date))), 0) as paid_paise,
  (select p.id from payments p
    where p.member_id = m.id and p.status = 'paid'
      and (p.membership_id = ms.id
        or (p.membership_id is null and ms.id is not null
            and (p.paid_at at time zone 'Asia/Kolkata')::date >= ms.start_date))
    order by p.created_at desc limit 1) as paid_payment_id
from members m
left join lateral (select * from memberships x where x.member_id = m.id order by x.end_date desc, x.created_at desc limit 1) ms on true
left join membership_plans pl on pl.id = ms.plan_id
where m.deleted_at is null`;

const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const d10 = v => (v == null ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)));

export function shapeFee(r, today) {
  const fee = r.fee_paise || 0, paid = r.paid_paise || 0;
  const due = r.membership_id ? Math.max(fee - paid, 0) : 0;
  const start = d10(r.start_date), end = d10(r.end_date);
  const days_late = due > 0 && start ? Math.max(0, dayDiff(start, today)) : 0;
  const expired = end ? end < today : false;
  const status = !r.membership_id ? 'no_plan' : due === 0 ? 'paid' : days_late > 0 ? 'overdue' : paid > 0 ? 'partial' : 'pending';
  return {
    member_id: r.member_id, membership_id: r.membership_id, full_name: r.full_name, member_code: r.member_code,
    whatsapp_number: r.whatsapp_number, member_status: r.member_status,
    plan_name: r.plan_name || null, start_date: start, end_date: end, paid_payment_id: r.paid_payment_id || null,
    fee_paise: fee, paid_paise: paid, due_paise: due, days_late, expired, fee_status: status, due_date: start
  };
}

export async function feeRows(tx, today) {
  const rows = (await tx.query(FEE_SQL)).rows;
  return rows.map(r => shapeFee(r, today));
}

export async function feeSummary(tx, today) {
  const rows = await feeRows(tx, today);
  // Whoever owes money first, the longest-late member at the top. Paid members come after.
  rows.sort((a, b) => (b.due_paise > 0) - (a.due_paise > 0) || b.days_late - a.days_late || String(a.full_name).localeCompare(String(b.full_name)));
  const pending = rows.filter(r => r.due_paise > 0);
  const first = today.slice(0, 7) + '-01';
  const collected = (await tx.query(
    `select coalesce(sum(amount_paise),0)::int c from payments
      where status='paid' and (paid_at at time zone 'Asia/Kolkata')::date between $1 and $2`, [first, today])).rows[0].c;
  return {
    today,
    collected_month_paise: collected,
    pending_paise: pending.reduce((s, r) => s + r.due_paise, 0),
    pending_count: pending.length,
    paid_count: rows.filter(r => r.fee_status === 'paid').length,
    rows
  };
}

export function register(c) {
  const { R, HttpErr, need, audit, todayIST, asMember, rateLimit } = c;

  // Owner: the fee list. Owner sees every member with the amount still owed and how many days late.
  R('GET', '/api/fees', { roles: ['owner', 'staff'] }, async () => ({
    tx: async tx => {
      const s = await feeSummary(tx, todayIST());
      // Members who tapped "pay by UPI" and said they paid. The owner checks their UPI app, then confirms.
      s.upi_pending = (await tx.query(
        `select p.id, p.amount_paise, p.created_at, m.full_name, m.member_code
           from payments p join members m on m.id = p.member_id
          where p.status = 'pending' and p.provider = 'upi_intent' and m.deleted_at is null
          order by p.created_at desc limit 50`)).rows;
      return s;
    }
  }));

  // Owner: write one message to one member, to everyone, or to everyone with a pending fee.
  R('POST', '/api/gym-messages', { roles: ['owner', 'staff'] }, async ({ u, b }) => {
    rateLimit('msg:' + u.gym_id, 30, 60000);
    const title = String(b.title || '').trim(), text = String(b.body || '').trim();
    need(title.length >= 1 && title.length <= 80, 'Write a title (1 to 80 characters)');
    need(text.length >= 1 && text.length <= 500, 'Write the message (1 to 500 characters)');
    const audience = ['all', 'pending', 'member'].includes(b.audience) ? b.audience : null;
    need(audience, 'Choose who gets the message');
    let sent = 0;
    return {
      tx: async tx => {
        let ids;
        if (audience === 'member') {
          need(b.member_id, 'Choose a member');
          const r = await tx.query(`select id from members where id=$1 and deleted_at is null`, [b.member_id]);
          if (!r.rows.length) throw new HttpErr(404, 'Member not found');
          ids = [b.member_id];
        } else if (audience === 'pending') {
          const rows = await feeRows(tx, todayIST());
          ids = rows.filter(r => r.due_paise > 0).map(r => r.member_id);
        } else {
          ids = (await tx.query(`select id from members where deleted_at is null`)).rows.map(r => r.id);
        }
        if (!ids.length) throw new HttpErr(400, 'There is nobody to send this to yet');
        for (const id of ids) {
          await tx.query(`insert into gym_messages (gym_id,member_id,title,body,created_by) values ($1,$2,$3,$4,$5)`,
            [u.gym_id, id, title, text, u.id]);
        }
        sent = ids.length;
        return { sent };
      },
      // Audit runs after the transaction: PGlite has one connection, so a second query inside it would deadlock.
      after: async () => { await audit(u.gym_id, u.id, u.role, 'MESSAGE_SENT', 'gym_messages', null, { audience, count: sent }); }
    };
  });

  // Owner: what was sent, and whether the member has opened it.
  R('GET', '/api/gym-messages', { roles: ['owner', 'staff'] }, async () => ({
    tx: async tx => (await tx.query(
      `select gm.id, gm.title, gm.body, gm.created_at, gm.read_at, m.full_name, m.member_code
         from gym_messages gm join members m on m.id = gm.member_id
        order by gm.created_at desc limit 200`)).rows
  }));

  // Member: my messages from the gym.
  R('GET', '/api/member/messages', { roles: ['member'] }, async ({ u }) => {
    const m = await asMember(u);
    return {
      tx: async tx => {
        const rows = (await tx.query(
          `select id, title, body, created_at, read_at from gym_messages
            where member_id=$1 order by created_at desc limit 100`, [m.id])).rows;
        return { rows, unread: rows.filter(r => !r.read_at).length };
      }
    };
  });

  R('POST', '/api/member/messages/read', { roles: ['member'] }, async ({ u }) => {
    const m = await asMember(u);
    return {
      tx: async tx => {
        await tx.query(`update gym_messages set read_at = now() where member_id=$1 and read_at is null`, [m.id]);
        return { ok: true };
      }
    };
  });

  // Member: a receipt for one of my own paid payments (RLS keeps it to my rows).
  R('GET', '/api/member/payments/:id/receipt', { roles: ['member'] }, async ({ u, params }) => {
    const m = await asMember(u);
    return {
      tx: async tx => {
        const { rows: [p] } = await tx.query(
          `select p.id, p.receipt_no, p.amount_paise, p.method, p.paid_at, p.status,
                  m.full_name, m.member_code, g.name as gym, g.address, g.gstin, pl.name as plan,
                  ms.start_date, ms.end_date
             from payments p
             join members m on m.id = p.member_id
             join gyms g on g.id = p.gym_id
             left join memberships ms on ms.id = p.membership_id
             left join membership_plans pl on pl.id = ms.plan_id
            where p.id=$1 and p.member_id=$2`, [params.id, m.id]);
        if (!p) throw new HttpErr(404, 'Receipt not found');
        if (!p.receipt_no || p.status !== 'paid') throw new HttpErr(400, 'A receipt exists only for a paid payment');
        return p;
      }
    };
  });
}
