# Backup and restore

Tested drill (tests/phase7b.test.js, 8 of 8 passed): backup from Super Admin, delete the whole database folder, restore into a new folder, start the server on it, check members, payments, audit log, custom fees and login all match, and that new data can be added.

## Make a backup
- In the app: Super Admin > Platform health > "Make backup now". The file is saved in `DATA_DIR/backups/` (private, mode 600). The reply shows its SHA-256 checksum.
- From the command line with the server stopped: `node scripts/backup.js /var/lib/spx /safe/place/backup.tgz` (also writes `backup.tgz.sha256`).
- COPY THE FILE OFF THE SERVER (another machine or cloud storage). A backup on the same disk does not survive a lost disk.
- The backup contains all gyms, members, payments and the encrypted integration keys. Treat it like the database itself. It does NOT contain `session.secret`; copy that file too, or everyone just logs in again.

## Restore
```
node scripts/restore.js /safe/place/backup.tgz /var/lib/spx-restored
cp /var/lib/spx/session.secret /var/lib/spx-restored/   # optional
DATA_DIR=/var/lib/spx-restored node server.js
```
- Restore checks the checksum file if it is next to the backup and stops if it does not match (tested with a damaged file).
- Restore refuses to write into a folder that already has a database (tested). It never overwrites.
- Practice this once on the real server before you need it.

## Not built
Automatic scheduled backups and automatic upload to cloud storage. Use a daily cron job that calls the backup script (server stopped) or the owner/Super Admin button, then copies the file away.
