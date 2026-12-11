# SPX GYM OS: deployment guide

Status: the app runs and is tested in TEST/MOCK mode on one machine. It has NOT been deployed to a real server, and no real integration (Razorpay, WhatsApp, Play Store) has ever been called. Every step below that touches the outside world is untested until you do it.

## What you need (the gym owner or the installer adds these)
| Item | Where it goes | Needed for |
|---|---|---|
| A small Linux server (1 vCPU, 1-2 GB RAM is enough to start) with Node 20+ | the server | running the app |
| A domain name and HTTPS (Caddy or nginx in front, or the host's proxy) | proxy | login cookie safety, GPS and microphone in the browser need HTTPS |
| SESSION_SECRET (long random text) | environment | login cookies. If not set, a file `data/session.secret` is created |
| INTEGRATION_KEY (long random text) | environment | encrypts the owner's saved integration keys |
| RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET | environment or Gym settings | real online payments. Not built to run without them. Empty = payments stay "pending" |
| WHATSAPP_APP_SECRET plus the WhatsApp Business token and number | environment or Gym settings | real WhatsApp. Empty = messages are only saved in the outbox, never sent |
| SUPER_EMAIL, SUPER_PASSWORD (12+ chars) | one command, below | the platform Super Admin login |
| Gym name, city, address, GPS point, working hours, GSTIN | the owner in Gym settings | "to be added by the gym owner". Never pre-filled |

## Install
```
unzip spx-gym-os.zip && cd spx-gym-os
npm install --omit=dev        # needs internet once
export DATA_DIR=/var/lib/spx   # keep the database OUTSIDE the code folder
export SESSION_SECRET=...      # long random text
export INTEGRATION_KEY=...
export COOKIE_SECURE=1         # cookie only over HTTPS
export PORT=8080
node server.js                 # do NOT set SEED_TEST. That would add fake demo data.
SUPER_EMAIL=you@example.com SUPER_PASSWORD='12+ characters here' node scripts/create_super.js
```
The server listens on 127.0.0.1 only. Put Caddy/nginx in front for HTTPS and forward to port 8080 with `X-Forwarded-Proto: https`.
Run it under systemd (or pm2) so it restarts after a crash or reboot.

## First day checklist
1. Open the site, sign in as Super Admin, add the gym (owner email + first password). Trial days are in Platform settings.
2. Owner signs in and fills Gym settings (name, city, address, GPS pin, radius). Creates plans. Nothing is pre-filled.
3. Take a backup (Super Admin > Platform health > Make backup now) and copy it off the server. Do this daily (see BACKUP_RESTORE.md).
4. Razorpay and WhatsApp: only after the owner has their own accounts. Use Razorpay TEST keys first. Payment is marked paid only after a verified webhook, or by an owner/staff manual entry.
5. Check Platform health once a day: errors in the last 24 hours, failed automations.

## Error monitoring (built in)
Every server error (HTTP 500, crash, unhandled promise) is saved with the route, status and a cleaned message (emails and long numbers removed, 200 characters max). Super Admin > Platform health shows the 24-hour count and the latest errors. It also shows failed automations. It does not send alerts by itself. If you want alerts to a phone or email, add a monitor (for example UptimeRobot or Better Stack) on `/api/health` and add a daily check of the error count. This part is not built.

## Updating
1. Make a backup. 2. Stop the server. 3. Replace the code folder, keep DATA_DIR. 4. `npm install --omit=dev`. 5. Start. New database changes in `db/` run only on a fresh database. For an existing database a migration step is needed: this is NOT automated yet (see KNOWN_ISSUES.md).

## Scaling honesty
The database is PGlite (real Postgres compiled to run inside Node, single connection). It is fine for the first gyms. Load test result: LOAD_TEST_RESULT.txt (500 members, every screen under 50 ms alone; 20 people hitting the dashboard at the same moment queue up, 95th percentile 2.4 s). Before you pass roughly 10 busy gyms, move to a hosted Postgres (Supabase or similar). The SQL is plain Postgres with row-level security; the plan was written for that move.

## Three app addresses
After deployment give out only: https://YOUR-DOMAIN/owner/ (owner and staff), https://YOUR-DOMAIN/member/ (members), https://YOUR-DOMAIN/admin/ (Super Admin, keep private). The owner can share the member link from More > Member app link.

## Watchdog (auto-restart and health check)
`scripts/watchdog.sh` checks `/api/health` every 20 seconds. After 2 failed checks it restarts the server (crash, hang). Events go to `$WD_DIR/watchdog.log` (default /tmp/spx-wd), server output to `server.log`. With `TUNNEL=1` it also watches the localhost.run tunnel, restarts it when dead, and writes the new public address to `$WD_DIR/url.txt`. The server already stores uncaught errors and 500s (Super Admin > Platform health).
Run: `DATA_DIR=/data PORT=8099 TUNNEL=0 bash scripts/watchdog.sh` (on a real host prefer systemd/pm2 with Restart=always, and keep TUNNEL=0).
Limits: if the whole machine or sandbox pauses, the watchdog stops too, and a tunnel address always changes after a restart. A corrupted database or a full disk cannot be auto-fixed; restore from a backup (docs/BACKUP_RESTORE.md). This reduces downtime, it does not promise zero errors.
