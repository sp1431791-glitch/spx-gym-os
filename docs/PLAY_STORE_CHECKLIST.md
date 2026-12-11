# Google Play Store checklist

Important: the Android app (Flutter) source is written but has NEVER been built, run or tested here. Flutter cannot run on the build machine. Everything below is a plan and draft text. The installer must build the app with Flutter, test on a real Android phone, and then submit.

## Accounts and assets you must add
- [ ] Google Play developer account (one-time fee, paid by the owner/company, not by this build)
- [ ] Final app name, package id, icon 512x512, feature graphic 1024x500, at least 2 phone screenshots
- [ ] Support email and website URL for the listing
- [ ] Signing key (keep the keystore safe and backed up)
- [ ] Company or gym legal name for the privacy policy: "to be added by the gym owner"

## Required declarations
1. **Privacy policy URL**: public page. Draft below.
2. **Data safety form**: Data collected: name, phone number, date of birth (optional), emergency contact (optional), photo (optional), approximate and precise location (only near the gym, for check-in), payment records (amount, method; no card numbers are stored by the app), app activity (check-in history). Data is encrypted in transit (HTTPS). Users can request deletion (the owner handles this; full erase tool is NOT built yet, see KNOWN_ISSUES).
3. **Background location declaration** (needed because automatic check-in works when the app is closed):
   - Feature: "Automatic gym check-in and check-out when the member enters or leaves the gym's area."
   - Why background is needed: a member should not have to open the app each time. Foreground-only location cannot detect arrival at the gym.
   - What is collected: only enter/exit events for the gym's geofence (a circle set by the owner) and the time. The app does not record a travel path.
   - User control: the member is asked for location permission with a screen that explains this first; the member can refuse and use the QR code or ask staff for manual check-in instead; permission can be turned off any time in phone settings.
   - Video: Google asks for a short screen recording of the permission prompt and the feature. Record it on a real phone. NOT done.
4. **Foreground service / location permission** wording in the Android manifest must match the declaration above.
5. **Content rating questionnaire**, **target audience** (adults; do not target children), **ads declaration** (no ads), **government/financial app** answers (the app records payments but does not move money itself).

## Privacy policy draft (replace the bracketed parts; have a lawyer check it)
> **[Company / gym name: to be added by the gym owner]** runs the SPX GYM OS app for **[gym name]**.
> **What we collect:** your name, WhatsApp/phone number, optional date of birth and emergency contact, membership and payment records, and your gym visits. If you allow location, we use it only to notice when you arrive at or leave the gym, to record your visit.
> **Why:** to manage your membership, record attendance, remind you about renewals and pending fees, and let the gym owner see reports.
> **Messages:** we send WhatsApp messages only if you agreed (opt-in). Reply STOP to opt out.
> **Who sees it:** the gym owner and staff of your gym. Other gyms cannot see it. We do not sell your data.
> **Payments:** online payments are handled by Razorpay. We do not store card numbers.
> **Storage and security:** data is sent over HTTPS and stored on servers in **[country/region: to be added]**.
> **Your choices:** you can refuse location and use the QR code; you can ask the gym to correct or delete your data at **[contact email: to be added]**.
> **Retention:** **[how long: to be added by the gym owner]**.
> **Changes:** we will update this page when this policy changes. Last updated: **[date]**.

## Before you press submit
- [ ] Build a signed release (AAB) with Flutter and install it on at least two real Android phones (one old, one new).
- [ ] Test location permission prompts, GPS check-in, QR check-in, notifications, offline behaviour.
- [ ] Test with the real backend URL over HTTPS.
- [ ] Internal testing track first, then closed testing, then production. New personal developer accounts must run a closed test with testers for a set period before production: check Google's current rule.
