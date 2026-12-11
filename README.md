# SPX GYM OS

Gym management PWA (Node + Postgres via PGlite). TEST/MOCK mode only so far: no real payments, WhatsApp or keys. Owner fields (gym name, address, GPS, GSTIN) are empty, "to be added by the gym owner".

## Run it
```
npm install
node server.js                       # real, empty database in ./data  (http://127.0.0.1:8080)
SUPER_EMAIL=you@example.com SUPER_PASSWORD='12+ characters' node scripts/create_super.js
SEED_TEST=1 DATA_DIR=/tmp/demo node server.js   # TEST fixtures + "TEST DATABASE" banner (fake data, for trying only)
```
Test logins in test mode: owner.a@demo.test / staff.a@demo.test / member.a@demo.test / super@demo.test, password demo1234.

## Tests (each starts its own server on its own port)
`node tests/<name>.test.js` for: rls, phase1 to phase7, phase7b (error monitoring + backup/restore drill), fee, guard, whatsapp, voice, attendance, load (500 members), and the *.ui.test.js browser tests (need Chrome at /usr/bin/google-chrome and puppeteer-core).

## Docs
docs/DEPLOYMENT_GUIDE.md, BACKUP_RESTORE.md, SECURITY_CHECKLIST.md, PLAY_STORE_CHECKLIST.md, KNOWN_ISSUES.md; LOAD_TEST_RESULT.txt.


## Three apps (same server)
- Owner and staff: /owner/
- Members: /member/
- Super Admin: /admin/
Each installs as its own app (Add to Home screen needs HTTPS on a real domain). The owner's More screen has a "Member app link" card (copy or share on WhatsApp). See docs/TEST_WALKTHROUGH.md.
