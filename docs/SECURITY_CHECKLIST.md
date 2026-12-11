# Security checklist

"Tested" means an automated test ran and passed on this build (test file named). "Your step" means someone must do it on the real server. Nothing here has been checked by an outside security reviewer. Get one before real money or many gyms.

## Done and tested
| Item | Evidence |
|---|---|
| Each gym sees only its own data (row-level security in the database, not only in screens). Owner, staff, member and Super Admin roles | tests/rls.test.js 69 checks, phase6 (18), phase7 gym isolation |
| Super Admin routes unreachable for owner/staff/member; Super Admin cannot use gym-data routes | phase6.test.js |
| Staff cannot: change fees, export members CSV, decide refunds, open revenue/cancelled/automation reports | fee.test.js, phase7.test.js |
| Suspended gym blocked on every API route | phase6.test.js |
| A payment becomes "paid" only after a verified webhook signature or an owner/staff manual entry. The database refuses anything else | phase3.test.js, guard.test.js |
| Refunds, cancels and deletes need explicit owner confirmation; AI only suggests | phase3/phase5 tests |
| WhatsApp replies are treated as unverified self-report; GPS vs self-report conflicts are flagged | phase4.test.js, whatsapp.test.js |
| Login rate limit (429 after repeated failures) | phase7.test.js |
| Passwords stored hashed (scrypt), session cookie HttpOnly, SameSite=Lax, Secure when behind HTTPS | phase7.test.js, db/seed.js |
| Security headers: CSP (self only), X-Frame-Options DENY, nosniff, HSTS over HTTPS | phase7.test.js |
| Writes need the `x-requested-with` header (basic CSRF protection) | server.js, phase tests |
| CSV export neutralises spreadsheet formulas (a name starting with = + - @) | phase7.test.js |
| Audit log: fee changes, refunds, corrections, report exports, backups | fee/phase7/phase7b tests |
| Error messages to users are generic; server errors stored with emails and long numbers removed | phase7b.test.js |
| Backup file is private (mode 600), checksum verified on restore, restore never overwrites | phase7b.test.js |
| No keys, demo data or gym details in the shipped build; fixtures only with SEED_TEST and a TEST DATABASE banner | code review, ui tests |
| Integration keys stored encrypted with INTEGRATION_KEY | phase4/phase6 tests |

## Your step on the real server (not tested here)
- [ ] HTTPS in front of the app, and `COOKIE_SECURE=1`.
- [ ] Set strong SESSION_SECRET and INTEGRATION_KEY. Keep them out of the code and out of chat.
- [ ] Never run production with SEED_TEST=1.
- [ ] Super Admin password 12+ characters, unique. Create with scripts/create_super.js.
- [ ] Firewall: only ports 80/443 open. The app itself listens on 127.0.0.1.
- [ ] Daily off-server backup (BACKUP_RESTORE.md) and one real restore drill.
- [ ] Razorpay: set the webhook secret; use test keys first; check the webhook URL is HTTPS.
- [ ] WhatsApp: check opt-in wording with the gym before any real message.
- [ ] Keep Node and `npm audit` up to date. Run `npm audit` before each release.
- [ ] Independent security review before launch.

## Known security gaps (honest)
- No two-factor login. No password-reset email (needs an email provider): owners reset via Super Admin.
- CSP allows inline scripts because the app is one HTML file. Splitting it would allow a stricter policy.
- Rate limits are kept in memory and reset when the server restarts.
- Session tokens are signed cookies without a server-side revoke list: "log out everywhere" is not built.
- Personal data (names, phones, GPS visits) is stored in plain database fields. Disk encryption is the host's job.
- Data-deletion on request (privacy law, Play Store account-deletion rule) has soft delete only. A full erase tool is not built.
