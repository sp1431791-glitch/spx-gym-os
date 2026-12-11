# Known issues and limits (honest list)

## Not tested on real things (needs the gym owner's accounts, a real phone, or a real server)
- Razorpay: payment links, real webhooks, real refunds. Only signature checks and the mock flow are tested.
- WhatsApp Business: no real message was ever sent or received. Templates are not approved by Meta yet.
- Real GPS on a phone, background location, QR scanning with a real camera.
- Voice: real speech recognition and the real Hindi (female) voice depend on the phone's browser. Only the command logic is tested.
- Flutter app: source written, never compiled or run.
- Real server deployment, real HTTPS, real load from many gyms.

## Limits of the current build
1. **Database migration**: files in `db/` run only on a brand-new database. There is no automatic upgrade for an existing database. Until that is built, a new version that changes the database needs a hand-written migration step.
2. **Single database connection** (PGlite): requests are processed one after another. Fine for small gyms (screens answer in 10 to 40 ms with 500 members). 20 people pressing the dashboard at the same instant wait up to about 2.4 s. Move to hosted Postgres before many gyms.
3. **Planner statistics**: the app runs `ANALYZE` on start, every 10 minutes and after every 100 writes. Without it dashboards were 15 times slower at 500 members (found and fixed in the load test).
4. **No automatic backups** and no automatic off-server copy. Manual or cron.
5. **Email**: nothing sends email (no password reset email, no invoice email). Owners get a reset from Super Admin.
6. **Subscription payments for the platform** (the gyms paying you Rs 499/599) are recorded and marked paid by the Super Admin by hand. No automatic collection.
7. **Multi-month fee**: a plan of N x 30 days renews at custom monthly fee x N. If the owner means something else, change `feeFor` in server.js.
8. **Attendance**: a visit needs at least 5 minutes (the gym setting). A visit with no check-out stays open: "Inside now" on the same day, "No check-out" on later days, time inside shown as unknown. It is never closed automatically. The owner can add the check-out with Correct.
9. **"Expiring" tile** always means "ends within 7 days" (or inside custom dates). It does not follow Today / Yesterday filters.
10. **Reports**: PDFs are plain tables in English letters (the PDF font cannot draw Devanagari). Long names are cut to fit the column. Reports show at most one year at a time. The on-screen preview shows the first 100 rows; the downloads have all rows.
11. **Admin screen times** show UTC in the error list. Gym screens use India time.
12. **Language**: English and Roman Hinglish only on screen, by design. Some less-used messages (for example server error texts) are English only.
13. **Accounts**: no two-factor login, no "log out everywhere", no full data-erase tool (soft delete only).
14. **Reports under staff**: staff can open attendance, outstanding, new members, retention and expiry reports. Revenue, cancelled and automation reports are owner only. Change in `reports.js` (OWNER_ONLY) if the gym wants otherwise.
15. **Test mode banner**: the "TEST DATABASE" banner shows only when started with SEED_TEST=1. Production never shows it and never has demo data.

- Two apps are separate web apps and Flutter entry points, but the login cookie is shared per browser: logging in to the Owner app on a phone replaces a Member app session on the same browser.
- The old address "/" still serves all roles; hand out only /owner/, /member/, /admin/.
- Flutter flavors (owner/member) have no Android gradle setup written. Untested.
- Text fields are limited to 2000 characters (name 100). Longer input is refused with a message.
- The dashboard answer is shared for 5 seconds between people of the same gym (cleared on every change), so 20 people at once now take about 0.15 s. Other screens with 20 people at once were not load tested.
- Hinglish mode now covers all screens through a phrase list (public/hinglish.js). Exceptions: the WhatsApp message templates (they stay English until the owner edits them), and any NEW text added later needs a line in that list. Test: tests/hinglish.ui.test.js.
