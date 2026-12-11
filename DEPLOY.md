# Deploying SPX GYM OS on a real host (Render + Neon)

The app runs the same way it does on a laptop, with one change: the database can live on a real Postgres server instead of the local PGlite file. Set `DATABASE_URL` and it uses that server. Leave it empty and it uses the local file, exactly as before.

## What the host needs

- Node 20 or newer.
- One web service that runs `npm install` then `npm start` (`node server.js`).
- These environment variables:

| Variable | Value | Why |
| --- | --- | --- |
| `DATABASE_URL` | the Postgres connection string from Neon | puts the gym data in the hosted database |
| `SESSION_SECRET` | a long random string, at least 32 characters | keeps logins valid across restarts; without it the app makes a new file on each boot and everyone is logged out |
| `COOKIE_SECURE` | `1` | the login cookie is only sent over HTTPS |
| `AUTO_BACKUP` | `0` | the app's own file backup is for the local database; the hosted database has its own backups |
| `NODE_ENV` | `production` | standard |
| `SEED_TEST` | not set | demo data must never be loaded on the real database |

`PORT` is set by the host. The app binds `0.0.0.0` automatically when `DATABASE_URL` is set, and `127.0.0.1` otherwise.

## First boot

On an empty database the app creates its own schema and runs every migration in `db/migrations/`, in order, once. Nothing is seeded. The owner opens `/owner/`, taps Sign up, and gets a gym with no plans and no members. Adding the first member needs a plan first; the Add member screen says so and links to Plans.

## Postgres notes

- Use the **direct** connection string, not the pooled one. The app runs every data request inside a transaction as the `authenticated` role, and that needs a session, not a transaction pooler.
- The app creates two database roles on first boot, `authenticated` and `anon`. Neon's default role can do that (`neon_superuser` carries `CREATEROLE`).
- Dates come back as plain strings, matching the local database, so the app never shifts a date by a day for IST.

## Things that stay local only

- The in-app backup button and the nightly backup file need the local database. On a hosted database they return a clear message instead, and the provider's own backups cover it.
- `scripts/backup.js`, `scripts/restore.js` work on the local file.
- `scripts/reset_2fa.js` works on both.

## Test status on a real Postgres

Every API suite passes against a real Postgres server except the three tests that cover the local backup file (`phase7b`), which cannot apply to a hosted database.

```
DATABASE_URL=postgres://... PG_RESET=1 PG_DB_PER_DIR=1 node tests/<name>.test.js
```

`PG_RESET=1` drops and recreates the schemas at boot; `PG_DB_PER_DIR=1` gives each server its own database so two servers in one test cannot wipe each other. Never set either on the real database.
