// Super admin access: a single-use setup link instead of a password that travels in a message,
// a password rule that refuses the obvious, a lockout that grows, and a log of every attempt.
// The authenticator step is left off by default: this owner has one Android phone and no
// authenticator app, so a TOTP wall would lock him out of his own platform, not protect it.
import crypto from 'crypto';

export const SETUP_TTL_MS = 24 * 60 * 60 * 1000;
const WEAK = ['password', 'passw0rd', '123456', '1234567', '12345678', '123456789', '1234567890', 'qwerty', 'qwertyuiop',
  'admin', 'admin123', 'letmein', 'welcome', 'iloveyou', 'monkey', 'dragon', 'sunshine', 'princess', 'football',
  'cricket', 'india', 'indian', 'gym', 'gym123', 'fitness', 'lucknow', 'spx', 'spxgym', 'changeme', 'secret', 'master',
  'superadmin', 'super', 'abc123', 'abcd1234', 'asdfgh', 'zxcvbn', 'aaaaaa', '111111', '000000', '696969'];

export function passwordProblem(pw, email) {
  const p = String(pw || '');
  if (p.length < 12) return 'Password must be at least 12 characters';
  const low = p.toLowerCase();
  if (WEAK.some(w => low === w || low.startsWith(w + w) || low.includes(w) && w.length > 5 && low.replace(/[^a-z]/g, '') === w)) return 'That password is too easy to guess. Use something only you would know';
  if (/^(.)\1+$/.test(p)) return 'That password is one repeated character';
  if (/^\d+$/.test(p)) return 'Use letters as well as numbers';
  const local = String(email || '').split('@')[0].toLowerCase();
  if (local.length >= 4 && low.includes(local)) return 'Do not use your email address inside the password';
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(p)).length;
  if (classes < 2 && p.length < 16) return 'Mix capitals, small letters, numbers or a symbol, or make it longer';
  return null;
}

export const hashToken = t => crypto.createHash('sha256').update(String(t)).digest('hex');
export const newToken = () => crypto.randomBytes(32).toString('base64url');

export function register(c) {
  const { R, db, HttpErr, need, audit, rateLimit, hashPw } = c;

  // Public: is this setup link still good? Used by the set-password screen before it shows a form.
  R('GET', '/api/admin/setup', { public: true }, async ({ q }) => {
    const tok = String(q.token || '');
    if (tok.length < 20) return { data: { valid: false, reason: 'invalid' } };
    const { rows: [t] } = await db.query(`select s.id, s.expires_at, s.used_at, u.email
      from admin_setup_tokens s join users u on u.id = s.user_id where s.token_hash = $1`, [hashToken(tok)]);
    if (!t) return { data: { valid: false, reason: 'invalid' } };
    if (t.used_at) return { data: { valid: false, reason: 'used' } };
    if (new Date(t.expires_at).getTime() < Date.now()) return { data: { valid: false, reason: 'expired' } };
    return { data: { valid: true, email: t.email, expires_at: t.expires_at } };
  });

  // Public: spend the link once and set the owner's own password. The link dies here.
  R('POST', '/api/admin/setup', { public: true }, async ({ b, ip }) => {
    rateLimit('setup:' + ip, 10, 600e3);
    const tok = String(b.token || '');
    need(tok.length >= 20, 'This setup link is not valid');
    const { rows: [t] } = await db.query(`select s.id, s.user_id, s.expires_at, s.used_at, u.email
      from admin_setup_tokens s join users u on u.id = s.user_id where s.token_hash = $1`, [hashToken(tok)]);
    if (!t) throw new HttpErr(400, 'This setup link is not valid');
    if (t.used_at) throw new HttpErr(400, 'This link has already been used. Ask for a new one');
    if (new Date(t.expires_at).getTime() < Date.now()) throw new HttpErr(400, 'This link has expired. Ask for a new one');
    const bad = passwordProblem(b.password, t.email);
    if (bad) throw new HttpErr(400, bad);
    const used = await db.transaction(async tx => {
      const r = await tx.query(`update admin_setup_tokens set used_at = now() where id = $1 and used_at is null returning id`, [t.id]);
      if (!r.rows.length) return false;
      await tx.query(`update auth.users set password_hash = $2 where id = $1`, [t.user_id, hashPw(String(b.password))]);
      return true;
    });
    if (!used) throw new HttpErr(400, 'This link has already been used. Ask for a new one');
    await db.query(`insert into admin_login_attempts (email, ip, ok) values ($1,$2,true)`, [t.email, ip || null]);
    await audit(null, t.user_id, 'super_admin', 'ADMIN_PASSWORD_SET', 'users', t.user_id);
    return { data: { ok: true } };
  });

  // Super admin only: issue a fresh link. Issuing one kills every earlier unused link.
  R('POST', '/api/admin/setup-link', { roles: ['super_admin'] }, async ({ u, b }) => {
    need(b.confirm === true, 'Confirm making a new setup link');
    const tok = newToken();
    const exp = new Date(Date.now() + SETUP_TTL_MS);
    await db.transaction(async tx => {
      await tx.query(`update admin_setup_tokens set used_at = now() where user_id = $1 and used_at is null`, [u.id]);
      await tx.query(`insert into admin_setup_tokens (user_id, token_hash, expires_at) values ($1,$2,$3)`, [u.id, hashToken(tok), exp.toISOString()]);
    });
    await audit(null, u.id, 'super_admin', 'ADMIN_SETUP_LINK_CREATED', 'users', u.id, { expires_at: exp.toISOString() });
    return { data: { token: tok, expires_at: exp.toISOString() } };
  });

  // Super admin only: what has been tried. Time, IP, and whether it worked.
  R('GET', '/api/admin/login-attempts', { roles: ['super_admin'] }, async () => ({
    data: { rows: (await db.query(`select email, ip, ok, created_at from admin_login_attempts order by created_at desc limit 200`)).rows }
  }));

  // Called from the login route. Counts recent failures and returns how long to wait, if at all.
  c.adminLockout = async (email) => {
    const { rows: [r] } = await db.query(`select count(*)::int c from admin_login_attempts
      where email = $1 and ok = false and created_at > now() - interval '15 minutes'`, [String(email || '').toLowerCase()]);
    const n = r ? r.c : 0;
    let wait = 0;
    if (n >= 9) wait = 900; else if (n >= 7) wait = 120; else if (n >= 5) wait = 30;
    return { failures: n, wait_seconds: wait };
  };
  c.adminAttempt = async (email, ip, ok) => {
    await db.query(`insert into admin_login_attempts (email, ip, ok) values ($1,$2,$3)`, [String(email || '').toLowerCase(), ip || null, !!ok]);
  };
}
