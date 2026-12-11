# Test walkthrough (role by role)

All run on a TEST database (SEED_TEST=1) in a phone-size browser (360 x 740). Mock mode only. Nothing real was sent.

## The three apps
| App | Address | Who | Screens |
|---|---|---|---|
| Owner | /owner/ | owner, staff | Home, Members, Plans, Alerts, More (+ Add, Edit, Attendance, Payments, Agent, Reports, Gym settings). Staff see fewer buttons and cannot open revenue, cancelled and automation reports. |
| Member | /member/ | members | Home (own plan, check-in), More (own details, logout). Nothing else. |
| Admin | /admin/ | Super Admin | Gyms, plans, platform health, errors, backup. |
The old address "/" still serves all roles (kept for the old tests). Do not give it to people.

## What was tested
- tests/apps.ui.test.js (13): own names, manifests, icons; wrong-role logins refused in each app; member cannot open owner screens (typed URLs); server returns 403 on owner APIs for a member; share-link card.
- tests/e2e.ui.test.js (8): owner adds a member, creates the member's login on screen, member logs in at /member/, sees only own data; wrong password message; logout; other gym cannot see the member.
- tests/walk.ui.test.js (34 screens): every screen for owner, staff, member, admin. Checks error text, "undefined/NaN/null", Devanagari, sideways scroll, console errors, API 5xx.
- tests/click.ui.test.js (299 clicks): presses every button, chip and tab on every screen for all four roles (skips delete/cancel/logout). No crash, no blank screen.
- tests/hostile.ui.test.js (17): script tags, SQL quotes, 200 KB text, huge prices, bad JSON, wrong types, formula cells in CSV, hostile login strings.
- All earlier suites (phase 1 to 7, rls, fee, load, whatsapp, voice, attendance).

## Mistakes found and fixed during the walkthrough
1. "Create member app login" button stayed visible after the login was created (server did not send user_id). Fixed.
2. Members could read the plan list through the API. Now owner and staff only.
3. A member could open the Reports screen by typing its address (the API refused the data, but the screen showed). Member app now only allows Home and More.
4. Very long text (200 KB) in notes and a huge plan price caused a server error (500). Now a clear 400 message: text limit 2000 characters, name 100, plan name 60, price up to 1,00,00,000, days 1 to 3650.
5. A bad member id in the address (not a UUID) caused 500. Now 404. Other bad database values now answer 400.
6. Phase 1 test broke when the public folder got sub-folders. Test fixed.

## Not covered by these tests
Real Razorpay, WhatsApp, GPS, camera, speech and Hindi voice; real phones; HTTPS and home-screen install; Flutter (never compiled).

## Edge-case round (11:00 to 11:05)
- tests/edge.test.js (11): old start dates ok, start date over a year ahead or a fake date (30 Feb) refused with a clear message, renew with bad fee or unknown plan, payment amounts 0 / 0.001 / negative / text / huge, 250.50 stored as 25050 paise, pause/cancel/delete need confirmation, resume when not paused, bad date filters, duplicate WhatsApp number in different writings.
- tests/fresh.ui.test.js (12): brand-new empty gym, Hinglish, slow network (400 ms, 50 KB/s): login page under 8 s, every screen friendly and clean.
Fixed in this round: renew with a negative or text fee gave a server error; a payment of 0.001 rupee gave a server error; a start date in year 2999 and 30 Feb were accepted or gave an unclear message.

## Hinglish round (11:05 to 11:30)
- Found: Hinglish mode only translated tabs, headings and tiles; most buttons, sentences and empty states stayed English. Fixed with a phrase layer (public/hinglish.js, Roman letters only). tests/hinglish.ui.test.js scans every owner and member screen and every button result: 0 English phrases left, 0 Devanagari.
- Found: screens shown to the customer still said "Arrives in Phase 2/4", "Voice: not built yet (Phase 5)", "saved for Phase 2". Fixed (wording removed, voice now says ready in test mode, duplicate empty "Check-in / out History" card removed).
- Found: 20 people opening the dashboard together took 3 to 5 s. Added a 5 second shared answer per gym that is cleared on every write: now about 0.15 s. Test checks it never shows stale numbers.
