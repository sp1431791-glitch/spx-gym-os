// Paste-import for a gym's existing members. One line per member, as copied from a register,
// a phone contact list or a WhatsApp message. Parsing lives here so the preview and the save use
// exactly the same rules. Nothing is guessed silently: every line comes back ok or with a reason.
const PHONE_DIGITS = s => String(s || '').replace(/[^0-9]/g, '');

export function normPhone(raw) {
  let d = PHONE_DIGITS(raw);
  if (!d) return null;
  if (d.length > 12) return null;
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length !== 10) return null;
  if (!/^[6-9]/.test(d)) return null;
  return '+91' + d;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// Accepts 2026-01-10, 10/01/2026, 10-01-2026, 10.01.2026 and 10 Jan 2026. Day-first, as Indian gyms write it.
export function parseDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[\s\-]([A-Za-z]{3,})[\s\-,.]*(\d{4})$/);
  if (m) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo) return iso(+m[3], mo, +m[1]); }
  return null;
}
function iso(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

const splitFields = line => line.split(/\s*[,\t;|]\s*|\s{2,}/).map(x => x.trim()).filter(x => x !== '');

// plans: [{id,name,price_paise,duration_days}]
export function parseImport(text, plans) {
  const out = [];
  const lines = String(text || '').split(/\r?\n/);
  lines.forEach((rawLine, i) => {
    const line = rawLine.trim();
    if (!line) return;
    const fields = splitFields(line);
    const row = { line: i + 1, text: line, name: '', phone: null, plan_id: null, plan_name: null, start_date: null, fee_paise: null, payment_status: 'pending', error: null };
    // phone: the first field that normalises
    let phoneIdx = -1;
    for (let k = 0; k < fields.length; k++) { const p = normPhone(fields[k]); if (p) { row.phone = p; phoneIdx = k; break; } }
    // name: the first field that is not the phone, not a date, not a plan name, not a number
    let nameIdx = -1;
    for (let k = 0; k < fields.length; k++) {
      if (k === phoneIdx) continue;
      const f = fields[k];
      if (parseDate(f)) continue;
      if (/^\d+(\.\d+)?$/.test(f)) continue;
      if (plans.some(p => p.name.toLowerCase() === f.toLowerCase())) continue;
      if (/^(paid|pending|cash|upi|unpaid)$/i.test(f)) continue;
      nameIdx = k; row.name = f; break;
    }
    if (nameIdx < 0) row.name = line.replace(/[,\t;|]+/g, ' ').replace(/\s+/g, ' ').trim();
    // remaining fields
    for (let k = 0; k < fields.length; k++) {
      if (k === phoneIdx || k === nameIdx) continue;
      const f = fields[k];
      const d = parseDate(f);
      if (d && !row.start_date) { row.start_date = d; continue; }
      if (plans.some(p => p.name.toLowerCase() === f.toLowerCase())) { const p = plans.find(p => p.name.toLowerCase() === f.toLowerCase()); row.plan_id = p.id; row.plan_name = p.name; continue; }
      if (/^\d{10,}$/.test(f.replace(/[^0-9]/g, '')) && f.replace(/[^0-9]/g, '').length >= 10) continue; // a long digit run is a phone attempt, never a fee
      if (/^\d+(\.\d+)?$/.test(f) && row.fee_paise === null) { row.fee_paise = Math.round(parseFloat(f) * 100); continue; }
      if (/^paid$/i.test(f)) { row.payment_status = 'paid'; continue; }
      if (/^(pending|unpaid)$/i.test(f)) { row.payment_status = 'pending'; continue; }
    }
    // A plan name on the line that matches nothing is refused, never quietly swapped for another plan.
    const strayPlan = row.plan_id || !plans.length ? null : fields.find((f, k) => k !== phoneIdx && k !== nameIdx && !parseDate(f) && !/^\d+(\.\d+)?$/.test(f) && !/^(paid|pending|unpaid|cash|upi)$/i.test(f));
    if (!row.plan_id && !strayPlan && plans.length) { row.plan_id = plans[0].id; row.plan_name = plans[0].name; }
    if (!row.start_date) row.start_date = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
    const anyDigits = fields.some(f => /^[+\d][\d\s\-()]{8,}$/.test(f));
    if (!row.phone) row.error = anyDigits ? 'That number does not look like a mobile number (it must be 10 digits and start with 6, 7, 8 or 9)' : 'No mobile number found on this line';
    else if (!row.name || row.name.length < 2 || /^[\d\s+\-()]+$/.test(row.name)) row.error = 'No name found on this line';
    else if (strayPlan) row.error = 'This line says "' + strayPlan + '", which is not one of your plans. Add that plan in Plans, then paste the list again';
    else if (!row.plan_id) row.error = 'No membership plan yet. Create a plan first, then paste the list again';
    else if (row.fee_paise === null) row.fee_paise = plans.find(p => p.id === row.plan_id).price_paise;
    out.push(row);
  });
  return out;
}
