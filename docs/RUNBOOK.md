# Runbook (v2, updated each phase)

## Run and deploy
- Start: `DATA_DIR=/data PORT=8080 node server.js` (HTTPS comes from the host or tunnel in front; set `COOKIE_SECURE=1`).
- Keep it alive: `DATA_DIR=/data PORT=8080 TUNNEL=0 bash scripts/watchdog.sh` or systemd/pm2 with Restart=always.
- Database changes: put a new numbered file in `db/migrations/` (for example `002_name.sql`). It runs once, in order, on the next start, on new and old databases. Applied names are in the `schema_migrations` table.
- Status: NOT deployed to a permanent host (needs a host account; free tiers may need a card). The demo runs behind a temporary tunnel.

## Backups
- Automatic: once a day (first check 60 s after start, then hourly) the server writes `DATA_DIR/backups/spx-auto-<time>.tgz.enc` plus a `.sha256` file, and keeps the newest 14. Set `BACKUP_KEY` (a long secret phrase, kept outside the code and the backup folder) to encrypt. Without it the file is NOT encrypted and the log says so.
- IMPORTANT: a backup on the same disk is lost with the disk. Copy the folder to another place regularly (your own phone or PC, another cloud). Automatic off-server copy is not built.
- Restore: `BACKUP_KEY=... node scripts/restore.js <backup.tgz.enc> <NEW_EMPTY_DIR>`, then copy `session.secret` from the old folder (or everyone logs in again; admin 2FA secrets are tied to this file and would stop working: use reset_2fa) and start with `DATA_DIR=<NEW_EMPTY_DIR>`. Restore refuses a wrong key, a missing key, a damaged file and a non-empty folder.
- Manual backup: Super Admin > Make backup now (plain, not encrypted).

## Admin two-factor login
- Super Admin > Admin security > Turn on. Use any authenticator app (free) with the setup key shown. Each code works once.
- Lost the app: stop the server, `node scripts/reset_2fa.js <DATA_DIR> <admin-email>`, start again, log in with the password, turn it on again.
- Keys: the 2FA secret is encrypted with a key derived from `session.secret`. Keep that file with your backups.

## Add a gym
Super Admin > Gyms > Add gym (name, owner name, owner email, starting password). The owner logs in at /owner/ and should change the password.

## Rotate keys
- Session secret: replace `DATA_DIR/session.secret` and restart. Everyone is logged out and admin 2FA stops working (reset it with reset_2fa).
- Backup key: set a new `BACKUP_KEY`; new backups use it. Old backups still need the old key, so keep it.

## Real Razorpay, WhatsApp, email
Not connected. They need an adult's account and ID (KYC) or paid services. Everything runs in mock mode until the owner adds keys (planned in v2 phase 4). Email is a mock outbox (Super Admin > `/api/admin/emails`); no email is ever sent yet.

## Tests
`node tests/<name>.test.js` for each file. CI file `.github/workflows/tests.yml` runs the API suites on every push, but has never run (needs a GitHub repository).
