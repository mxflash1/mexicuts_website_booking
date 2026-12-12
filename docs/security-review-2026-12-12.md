# MexiCuts security review — 2026-12-12

Status: local hardening prepared; not committed, pushed, or deployed. No production writes, exploit traffic, test SMS, test email, or customer-data enumeration were performed. Existing unrelated work was preserved.

## Confirmed source-code findings and fixes

- **High: unauthenticated privileged HTTP operations.** Sixteen exported payment, sheet reconciliation, diagnostics, test messaging, and maintenance functions lacked application authentication. A shared guard now requires a Firebase bearer token, verifies revocation/disabled-user state, and requires the boolean `admin` custom claim before executing the handler. The payment UI now supplies its token. CORS alone is not authorization.
- **High: phone-only guest authorization.** Lookup, cancellation and rescheduling could accept knowledge of a guest phone number. Lookup now requires login; guest access requires the matching `phone_number` claim in a verified Firebase token or an existing scoped Wallet token. Account bookings remain restricted to their owner or a scoped Wallet token. Legacy password accounts use synthetic email addresses and do not automatically qualify as verified phone identities. Guests without suitable proof must contact the barber; adding a genuine OTP flow is a separate migration.
- **High: stored markup in admin client views.** Client-editable phone, status, and booking-count values entered HTML without escaping. Client display fields now render as text, inline JavaScript arguments escape both JS and HTML delimiters, and stored profile data cannot override the canonical document ID. Regression tests include markup, entity-encoded quotes, and backslash/quote payloads. This fixes the reviewed client-list/detail surfaces, not an assertion that every template has been audited.
- **Privilege provisioning:** owner-email matching no longer grants initial admin access through `promoteSelfToAdmin`; an existing admin claim is also required. Initial provisioning belongs to a trusted Admin SDK operator. Existing admin deletion and promotion token verification now checks revocation.
- **Dependencies:** the default functions production audit initially reported 29 advisories (4 critical, 11 high, 13 moderate, 1 low). Updated Firebase Admin/Functions, Nodemailer and lockfile dependencies; pinned Joi 17.13.9 through an override because PassKit pins an affected version. Added the modular Firebase Admin compatibility adapter and upgraded its test helper. Final production audit: zero known advisories in `functions` and `agent-functions`. This is registry evidence, not proof of absence of vulnerabilities.
- **Hosting:** added MIME sniffing protection, a referrer policy and a limited CSP prohibiting object embeds, foreign base URLs and framing. Existing stricter consent-page CSP is preserved. This is not a full script CSP migration.

## Production infrastructure observations (read-only)

Cloud Functions v2 inventory returned 41 functions; the affected endpoint names are deployed. Many deployed functions still report Node 20 while current source targets Node 22. The checked runtime functions use a shared Compute default service account. Project IAM contains three service-account Editor grants, plus service-specific grants; no project-level allUsers/allAuthenticatedUsers binding appeared. Function-level public invocation is intentional for Firebase-token endpoints but must be accompanied by application authorization. Source findings were not reproduced against live mutating endpoints, and deployed code equivalence has not been established.

The deployed inventory also contains `barberDeviceApi`, which is absent from the inspected default/agent code entry points. Locate and audit its deployed source before describing this as a complete infrastructure review.

## Remaining work and deployment limits

1. Prepare an isolated release from current production sources/file maps, applying only these reviewed security changes; do not deploy the dirty working tree wholesale. Deploy the reviewed backend and matching hosting changes together after approval, using Node 22. Verify unauthenticated and ordinary-customer rejection, admin payment operations, owner booking management and Wallet delivery. Test financial/messaging side effects with controlled fixtures only.
2. Replace shared broad Editor runtime privileges with dedicated, narrowly scoped service accounts. First map Firestore, Auth, Secret Manager, Cloud Tasks, Sheets and Wallet dependencies; apply and verify incrementally to avoid disabling appointments or reminders. No IAM permissions were changed in this pass.
3. Restrict client-writable profile fields in Firestore rules and migrate legacy client-side booking counters/profile recovery. Current own-profile writes still permit business metadata edits. Do not use profile fields for authorization; backend claims remain the authority. Validate rule changes with the Firestore emulator and real signup/recovery flows.
4. Add verified guest recovery and stronger booking-abuse controls (App Check where supported, distributed endpoint limits, quotas and alerts). Existing booking limits are not a comprehensive denial-of-service defense.
5. Review remaining HTML templates, deployed Firestore/storage rules, function-level IAM, audit logs, key lifecycle, Auth configuration/MFA, backups and recovery. No evidence-of-compromise conclusion is made.

## Verification

After approval, the exact security-only staged tree was exported and tested independently on Node 22: 151 passed, 0 failed, 0 skipped. The larger working-tree run below includes unrelated pre-existing work, which is excluded from this commit.

- Regression suite on Node 22: 211 passed, 0 failed, 1 skipped (212 total). Emulator integration is skipped unless configured; unit/in-memory tests do not establish deployed rule behavior.
- Admin authorization tests reject missing, invalid/revoked, ordinary-customer and non-boolean admin tokens before side effects; allow real admins; cover preflight and all 16 privileged export registrations.
- Self-promotion regression rejects a caller with the owner email but no admin claim.
- Guest authorization tests reject submitted/profile phone knowledge, malformed phones and other account identities.
- Admin DOM regressions verify hostile profile fields remain text and authenticated payment requests carry the Firebase token.
- Production entry-point load check covers Firebase Admin 14 modular migration, including Wallet exports; no network business operations are invoked.
- `npm audit --omit=dev`: zero known findings for both deployed function packages.
- `git diff --check`; branch and remote inspected. Remote branch tip matched local HEAD at review time (`f86dfad`); this is the pre-existing commit, not a commit for these changes.

## Proposed Git scope

Security-only hunks in `functions/index.js`, `firebase.json`, `package.json`, `public/js/admin-payments.js`, `public/js/admin-clients.js`, and `public/js/admin-interactions.test.js`; full changes to `functions/customer-access.js`, its tests, `functions/package.json`, `functions/package-lock.json`, and `functions/wallet/functions.js`; new `functions/admin-access.js`, `functions/admin-access.test.js`, `functions/admin-sdk.js`, and this report. Exclude all pre-existing unrelated modifications and untracked features.

Suggested commit: `Harden MexiCuts endpoint authorization and admin rendering`

Branch: `agent/publish-mexicuts-updates`
Remote: `origin` — `git@github-mexiserver:mxflash1/mexicuts_website_booking.git`

Reference: Firebase's [ID token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens), [custom claims](https://firebase.google.com/docs/auth/admin/custom-claims), and [field access rules](https://firebase.google.com/docs/firestore/security/rules-fields).
