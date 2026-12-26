# Apple Wallet client card architecture

Status: per-client invitation pilot live on 7 December 2026. Only the owner’s selected client account is enabled; all other clients default off.

## Using client cards

- In the web admin, open **Clients → a client → Loyalty card invitation**. Every client has an independent On/Off switch. On enables that client’s sign-in popup, card download, automatic Wallet updates and personal messaging after installation. Off hides the invitation, stops Wallet sends and retains normal SMS. No one is enrolled automatically.
- Clients sign in at `https://mexicuts.au/#walletPassSection` on an iPhone and choose **Add client card to Apple Wallet**.
- Downloading a card is not installation. The admin shows installed only after Apple registers a device. Apple's acceptance of a push is not proof that the phone displayed an alert.
- With `settings/wallet.enabled == true` AND `walletEnrollments/{uid}.enabled == true`, confirmations, rescheduling updates and 24-hour reminders go to Wallet for clients with a pass and registered device. Everyone else retains SMS. Missing settings default to SMS.
- Removing the card unregisters the device. Invalid APNs tokens remove only the affected registration, restoring SMS fallback if no device remains.
- Android clients continue with SMS; Google Wallet is not implemented.
- Notifications depend on the client's Wallet notification settings and Apple's delivery. Inspect the last update status in the client panel and refresh after resolving failures.
- The deployed website's existing booking-management page remains available from the card and can ask for the client's phone number. The local signed-action implementation is a separate compatibility enhancement; do not deploy only one half of the client/server action-token flow.

## Operational configuration

The selected Pass Type ID is `pass.au.mexicuts.mexicard`, team `G3AXWXAN8F` (Orban Labs), with certificate expiry 8 January 2028. It replaces `pass.com.orbanlabs.walletcontentdelivery` for the owner-only notification-icon cache test. The replacement uses a new serial while preserving the member number and card artwork; the owner must remove the old pass and add the new one. Prior signing versions and identity/registration backups are retained for rollback. Signing credentials are in Firebase Secret Manager, never source control. Preserve `WALLET_AUTH_SECRET` for issued passes; rotating it invalidates their authentication. `getOrCreatePassIdentity` rejects a stored pass type that differs from signing configuration, requiring an explicit migration rather than generating an invalid pass.

The independent `syncWalletBooking` Firestore trigger refreshes cards on booking creation, approval/rejection, cancellation, rescheduling, service changes and client reassignment. `pushWalletPassUpdate` retries failed APNs requests; it ignores delivery-status-only document writes to avoid loops. APNs receives an empty JSON dictionary using the pass certificate over HTTP/2. Updates may be stored by APNs for up to 24 hours for offline devices.

Pass update cursors are allocated from a shared transactional `walletMetadata/updates` counter, so an update to one pass is not hidden by a larger cursor from another pass. Wallet reads always return the latest bundle, avoiding same-second Last-Modified truncation.

`adminWalletCard` requires a verified, non-revoked admin ID token. It supports only client-card download and refresh. `notifyReschedule` also requires admin authentication and reads recipient/details from the saved booking; request-supplied phone numbers are not used.

The existing Cloud Tasks reminder scheduling and duplicate-delivery protection remain in place. Its receipt distinguishes a Wallet update queued from an SMS accepted. The daily Wallet frequency scan is described in the December 9 frequency-reminder entry below.


## Existing system map

| Concern | Existing implementation | Wallet integration point |
| --- | --- | --- |
| Client identity | Firebase Authentication plus `users/{uid}` | One persistent Store Card per authenticated user |
| Appointments | `bookings/{bookingId}` with `userId`, `timeSlot`, service, price, and `pending` / `approved` / `rejected` status | Derive the next active and latest completed appointment |
| Availability | `bookedSlots/{slotId}` plus `settings/availability` | Existing booking and reschedule flows stay authoritative |
| Booking creation | `createGuestBooking` HTTPS function | Bump an issued pass after a linked booking is created |
| Approval | `handleBookingStatusChange` Firestore trigger | Bump the pass and use the confirmation change message when approved |
| Cancellation | Customer/admin flows delete the booking document | Bump the pass from the delete trigger |
| Rescheduling | `rescheduleBooking` transaction updates `timeSlot` | Bump the pass after the transaction commits |
| Authentication | Firebase ID tokens for the website; admin custom claim for CRM | Pass issuance requires the client's ID token; Wallet calls use `ApplePass <token>` |
| Background jobs | Firebase scheduled functions | Reuse for 24-hour and frequency reminder scans |
| Notifications | Twilio SMS, Nodemailer email, scheduled reminder function | Installed clients use Wallet; others retain SMS when rollout is enabled |
| Deployment | Firebase Hosting, Firestore, Cloud Functions v2 in `us-central1` | Wallet endpoints are HTTPS Cloud Functions |

The current booking lifecycle does not have a persisted `completed` status. A booking is treated as completed when its slot is in the past and its status is `approved` (legacy missing statuses are treated as approved). Pending and rejected bookings are not displayed as confirmed upcoming appointments on the Wallet card.

## Files in this slice

- `functions/wallet/booking-state.js`: normalizes booking lifecycle and chooses next/latest appointments.
- `functions/wallet/frequency.js`: replaceable median visit-frequency calculation.
- `functions/wallet/reminder-state.js`: eligibility and deduplication keys.
- `functions/wallet/pass-model.js`: pure Store Card `pass.json` model and semantic actions.
- `functions/wallet/repository.js`: Firestore pass identity, update tags, devices, and registrations.
- `functions/wallet/pass-service.js`: loads client data and signs `.pkpass` bundles.
- `functions/wallet/web-service.js`: Apple's Wallet update web-service routes.
- `functions/wallet/functions.js`: Firebase function exports and secret bindings.
- `functions/wallet/push-service.js`: certificate-authenticated APNs updates and invalid-registration cleanup.
- `functions/wallet/notification-routing.js`: installed-card routing with SMS fallback.
- `functions/wallet/*.test.js`: state, frequency, update, deduplication, and field tests.
- `public/js/wallet-pass.js`: authenticated client download control.
- `public/js/admin-clients.js`: CRM pass identity and installation-state display.
- `firestore.rules`: admin-only reads for Wallet operational metadata.

## Firestore schema

`walletPasses/{clientId}`

```text
clientId
serialNumber                 stable opaque UUID
passTypeIdentifier
authenticationTokenHash      SHA-256 only; raw token is derived from a server secret
updateTag                     monotonically increasing integer
createdAt
lastUpdatedAt
lastPassDownloadedAt
lastBookingId
lastNotificationType
lastFrequencyReminderCycle
```

`walletDevices/{deviceLibraryIdentifier}`

```text
pushToken
createdAt
updatedAt
```

`walletRegistrations/{registrationId}` where the ID is a hash of device library ID, pass type ID, and serial number:

```text
deviceLibraryIdentifier
passTypeIdentifier
serialNumber
clientId
createdAt
updatedAt
```

The raw Wallet authentication token is never persisted. It is deterministically derived with HMAC-SHA256 from `WALLET_AUTH_SECRET` and the client ID; only a SHA-256 verifier is stored. Apple requires that this token remain unchanged for the lifetime of an updated pass.

## Data and booking-state flow

1. An authenticated client requests `downloadWalletPass`.
2. The server loads `users/{uid}`, creates or reuses `walletPasses/{uid}`, and queries linked bookings.
3. Approved future bookings produce the upcoming state. The earliest is rendered.
4. Approved past bookings produce the no-upcoming state. The latest is rendered.
5. Semantic `book`, `reschedule`, and `cancel` actions are created independently of the Store Card renderer.
6. The current renderer exposes actions in back fields. A future renderer can map the same action objects to Featured Actions without changing CRM logic.
7. The model is signed with the Pass Type ID certificate and returned as `application/vnd.apple.pkpass`.

## Wallet update flow

1. A booking mutation calls `markPassUpdated(clientId, reason, bookingId)`.
2. The pass update tag increments transactionally.
3. The retry-enabled pass update trigger sends an empty JSON payload to each registered Wallet push token using the configured pass signing certificate.
4. Wallet calls `GET /v1/devices/{device}/registrations/{passType}?passesUpdatedSince={tag}`.
5. The service returns changed serial numbers and the newest opaque update tag.
6. Wallet calls `GET /v1/passes/{passType}/{serial}` with `Authorization: ApplePass <token>`.
7. The server regenerates the pass from current CRM state using the same serial number and authentication token.

## Notification-state flow

- Confirmation: approval marks the pass updated with `booking-confirmation:<bookingId>`. A changed appointment field carries `changeMessage`.
- 24-hour reminder: the scheduler claims `appointment-24h:<bookingId>` transactionally before bumping the pass. A hidden back-field value changes to trigger its `changeMessage`; visible appointment fields remain unchanged.
- Frequency reminder: the daily scheduler uses the arithmetic average from at least two distinct approved visit days since February 14, 2026, matching admin stats. No business-default reminder is sent. Upcoming approved or pending bookings suppress it. A transactional claim keyed by the last visit prevents repeats even if earlier history changes.

Wallet APNs is only a signal that tells Wallet to retrieve the latest pass. It is not used as a generic push-notification payload.

## Security

- Client issuance requires a valid Firebase ID token; the server ignores client-supplied user IDs.
- Admin Wallet metadata remains read-only and requires the existing admin custom claim.
- Pass authentication uses constant-time hash comparison.
- Serial numbers are opaque and do not expose Firebase UIDs.
- Booking action URLs use a signed, purpose-bound management token. Raw booking IDs and phone numbers are not authorization.
- Signing material and HMAC secrets are Firebase Secret Manager values, never repository files.
- Wallet endpoints validate pass type, serial number, and `ApplePass` authorization before returning client data.
- Production `webServiceURL` must be HTTPS. Pass update pushes work only through APNs production.
- No NFC data is included.

## Required Apple/Firebase configuration

- Apple Developer Program membership.
- A Pass Type ID such as `pass.au.mexicuts.client`.
- Pass Type ID signing certificate and private key.
- Apple WWDR intermediate certificate.
- Firebase secrets: `APPLE_WALLET_PASS_TYPE_ID`, `APPLE_WALLET_TEAM_ID`, `APPLE_WALLET_SIGNER_CERT_BASE64`, `APPLE_WALLET_SIGNER_KEY_BASE64`, `APPLE_WALLET_SIGNER_KEY_PASSPHRASE`, `APPLE_WALLET_WWDR_CERT_BASE64`, `WALLET_AUTH_SECRET`, and `WALLET_ACTION_SECRET`.
- Pass assets in `functions/wallet/assets/` at Apple's required sizes before a real pass can be signed.

## Original implementation sequence (historical)

1. Current slice: model, persistence, signed download path, client control, admin connection state, tests.
2. Wire every booking mutation to an update tag and implement certificate-authenticated APNs pushes.
3. Add idempotent 24-hour Wallet reminder claims alongside the existing SMS scheduler.
4. Add idempotent frequency reminders with conservative median logic.
5. Add operational metrics, invalid push-token cleanup, and certificate-expiry monitoring.
6. When Apple's future Store Card actions are production-ready, add a renderer that consumes the existing semantic action model.


## Deployment and verification: 7 December 2026

- Created six Node 22 Wallet functions: `downloadWalletPass`, `walletPassWebService`, `resolveWalletAction`, `adminWalletCard`, `pushWalletPassUpdate`, `syncWalletBooking`. Refreshed pass-serving functions with booking-specific notification text.
- Updated only the deployed-source notification portions of `sendBookingNotification`, `handleBookingStatusChange`, `notifyReschedule`, `rescheduleBooking`, and `sendAppointmentReminder`; migrated those five to Node 22. Preserved all other deployed handlers and unrelated local changes.
- Published eight scoped Hosting files over the existing live manifest, final version `a58fd7e7f3bb5013`. Verified every scoped file byte-for-byte on both `mexicuts.au` and `mexicuts-booking.web.app`, plus full-manifest preservation.
- Added only admin-readable Wallet pass/registration rules to the live Firestore rules. Device tokens remain server-only.
- Enabled and read back `settings/wallet.enabled=true`, with mode `installed-cards-with-sms-fallback`.
- Verified a synthetic signed pass and its cryptographic signature using the approved identity; verified encrypted production signing configuration and a production APNs connection using an intentionally invalid test token. No real client push or SMS was sent for testing, and no client booking was changed.
- Live endpoints reject missing or invalid authentication with HTTP 401. All dependent functions verified ACTIVE.
- All 79 tests in the isolated proposed commit pass, including installed/absent-card routing, APNs failure and token cleanup, shared cursor ordering, admin refresh/error recovery and reminder deduplication. The broader working-tree suite also passed.
- Browser automation was unavailable. A real iPhone Add to Wallet and notification check remains to be performed by the user; APNs acceptance does not prove on-device delivery.
- Release sources, manifests, verification output and scoped review patch: `/tmp/mexicuts-wallet-work/`. Signing exports were removed after configuration. Git commit/push awaits explicit approval; no commit hash exists for this change.

A concurrent release subsequently published `ea797334ae22dd23`, adding site discovery metadata and authenticated customer-management request headers. Final inspection confirmed it preserved the Wallet UI, assets, notification messages and all ten dependent function deployments. No newer work was overwritten.

## Per-client pilot and personalised messages: 7 December 2026

- Invitations live in server-write-only `walletEnrollments/{uid}`, not the client-editable user profile. Admins can read the list; clients can only read their own invitation. The `adminWalletCard` endpoint checks a verified admin claim for toggles and messages. Card downloads and registration also enforce eligibility.
- A selected, signed-in client gets a native loyalty-card dialog. “Not now” dismisses that invitation version for the browser session; an off/on toggle increments the version and invites them again. Installed clients no longer get the popup. Sign-out, account changes and disabled invitations cancel stale UI responses.
- Every client’s admin panel offers a personal message composer, enabled only when the invitation is on and a device is registered. Up to 240 characters, with a one-minute interval and request-ID receipts to prevent duplicate sends on retries. Messages update a separate pass back-field with a change message, preserving automatic appointment messages. Apple controls the actual alert display.
- All automatic notification paths and the APNs push worker check the per-client enrollment. Other clients continue receiving the existing SMS notifications. This is a per-client rollout, not a global customer invitation.
- The owner’s unique account matching the supplied phone ending 8123 was enabled, with exact readback confirming one enabled invitation. No personal test message was sent and no customer booking was changed.
- Updated ten existing functions using their current deployed sources, preserving unrelated changes. Published six scoped Hosting files over the latest live manifest as `d69b79125e7cd73a`, with exact bytes verified on both public domains. All deployment operations completed. Updated Firestore rules only for invitation reads; writes remain server-only.
- Verification: 47 targeted tests passed after removing duplicated test-fixture execution; the full working-tree suite also passed (134 passed, one pre-existing skip before fixture deduplication). Tests cover default-off clients, re-inviting, dismissal, installed cards, sign-out races, independent admin switches, message installation checks, idempotency/rate limits and preserving appointment notification fields. Live unauthenticated invitation mutation returns 401. Physical iPhone popup, installation and alert rendering remain for the owner’s test.
- The earlier broad installed-card policy is superseded by this per-client gate. Review patch and release evidence remain in `/tmp/mexicuts-wallet-work/`; Git commit/push still require approval.

Final isolated review verification: all 87 tests pass with only the proposed Wallet changes applied to HEAD; no unrelated working-tree changes are required.

### 2026-12-07 — Branded invitation and installation confirmation

Replaced the generic invitation with the existing MexiCuts pixel mascot, tricolour accent, retro headings and readable body text. Added Apple's unmodified Add to Apple Wallet SVG badge (https://developer.apple.com/assets/elements/badges/add-to-apple-wallet/add-to-apple-wallet.svg). A download now enters a waiting state; bounded polling, window focus/pageshow, visibility restoration and a manual check refresh server registration status. Only confirmed registration displays “You’re in” and Done. Account switches and disabling invitations cancel pending work.

Five frontend tests pass, covering opt-in gating, dismissal, stale authentication responses, download-versus-installation, return-from-Wallet confirmation and disabled polling. Deployed only index, site CSS, Wallet JS and the badge as Hosting version `ad9c4f9c18397c52`; verified all four files byte-for-byte on both production domains and preserved the full previous manifest. Browser preview was unavailable; physical iPhone appearance and add flow remain a user check. No enrollment settings changed.

Validation follow-up (2026-12-07): all 89 tests passed in the isolated Wallet review tree. Branch `agent/publish-mexicuts-updates` is even with origin after fetch; no commit or push performed.

- **2026-12-07 — Wallet message recipient fix:** Client detail loading omitted the Firestore document ID, causing message buttons to submit without `clientId` and receive “Invalid card request”. Preserve the document ID after profile data so missing/stale profile IDs cannot override the recipient. Two click-through regression cases reproduced the failure before the fix; all 26 admin interaction/enrollment tests pass afterward. Deployed only admin HTML cache version and client JS as Hosting `3429c82a480016e2`, preserving the remaining manifest. No real message was sent during verification. Repository: `/Users/moliveracervantes/Desktop/Coding/mexicuts_website_booking-main`. Commit/push pending explicit approval.

- **2026-12-07 — Wallet push and SMS routing:** Verified Apple's acceptance of the owner's recent message and subsequent successful device pass fetch. Owner clarified the alert appeared on the Lock Screen, not as an immediate foreground banner; notification presentation is not confirmed by APNs acceptance. Added admin “Check delivery” to read current Wallet/SMS routing and push status without sending anything. Appointment routing now requires a usable device token before suppressing SMS; orphaned/missing-token registrations keep SMS, while another valid device still permits Wallet. Personal message field now exists on new cards before the first message so future messages change an existing alert field. Confirmations, reschedules and 24-hour reminders remain gated by global enablement, per-client invitation and usable installation. No additional clients enabled and no test messages sent.

  Verification: 64 focused tests and 99 isolated review-scope tests passed; all eight scoped function updates completed ACTIVE. Two-file admin Hosting release `2ce01ec6d3230b4c` verified byte-for-byte on both domains, preserving the full manifest. Repository `/Users/moliveracervantes/Desktop/Coding/mexicuts_website_booking-main`; branch `agent/publish-mexicuts-updates` even with origin; commit/push pending explicit approval. Apple references: https://developer.apple.com/library/archive/documentation/UserExperience/Conceptual/PassKit_PG/Updating.html and https://support.apple.com/en-gb/guide/iphone/iph7c3d96bab/27/ios/27 .


## 2026-12-09 — MexiCard presentation and booking feedback

Local update (not deployed): card description and download filename are now MexiCard; the header uses a generated retro pixel wordmark, a black card background, cream text and warm amber labels. Notification icons have opaque dark backgrounds at 38/76/114 pixels; logos are 150×50 points at 1x/2x/3x. Native appointment fields retain Wallet typography; artwork carries the custom lettering. Apple controls final layout and notification presentation.

Confirmation text is “Booking confirmed for {Brisbane date} at {time}.” Appointment date/time fields no longer each request separate alerts; the stable notification-state field always has its change template, including before the first booking. Actual iPhone notification wording needs checking after deployment and card refresh.

Customer rescheduling omits the technical Wallet queue status. Removed obsolete `slotContainer` references after successful booking/rescheduling (the weekly calendar owns form-reset rendering), and optional confetti cannot prevent successful completion when the CDN global is missing. Cancellation keeps its dialog visible with an animated spinner, busy label, disabled controls and duplicate-click protection until completion; failed requests restore retry controls.

Verification: 42 focused Wallet, booking completion, calendar, invitation and cancellation tests passed; syntax/whitespace checks; PNG dimensions and full opacity checks; visual inspection of scaled branding; real browser cancellation preview using a simulated response. No real bookings, customer notifications, deployment, commit or push performed. Task baselines are in `/tmp/mexicard-update/`. New tests reproduce both post-save failures against the old booking handler.

Design reference: https://developer.apple.com/design/human-interface-guidelines/wallet


### Approved deployment — 2026-12-09

Published Hosting `5f54a3bf1ad6e691`: only index.html, booking.js and style.css changed over `a02d8d1fc93b6ec3`; all 64 file hashes and unchanged routing verified, with exact served bytes on both production domains. Updated only downloadWalletPass, walletPassWebService and adminWalletCard from their current production archives; all ACTIVE, existing secret bindings/runtime/access configuration preserved. A live packaging check caught an invalid empty optional logoText field; removed it and added a real pass-packager regression test before completing the release. The final live owner card passed cryptographic-signature, model and all-six-image checks.

Read-only checks confirmed exactly one enabled enrollment, matching the owner's admin claim and known phone suffix. No enrollments were changed. Refreshed only that owner's card (update cursor 11); APNs accepted the update. This is not proof of notification presentation on the phone. No bookings or personal messages were created. The isolated proposed commit passed all 117 tests and backend export loading; staged whitespace checks passed. Git scope includes the previously uncommitted Wallet implementation and the customer-feedback changes, retaining unrelated agent/voice/admin/date-override work outside this commit. Audit: `/tmp/mexicard-release/`.


### Notification-only follow-up — 2026-12-09 (local, awaiting approval)

Pending booking creation/edit/deletion previously queued a pass update and replaced the last meaningful notification with fallback Current; the unconditional alert template displayed that internal status. The booking-change classifier now skips pending-only changes. Approval still emits confirmation, including approval combined with a time change; confirmed reschedules/cancellations and rejection remain supported. Moving an approved booking back to pending refreshes the card silently. Pending/unknown/missing-target notification states have no changeMessage. organizationName is now MexiCard for notification branding; description remains MexiCard. All card-front fields, colours, barcodes and image files are unchanged.

Verified 34 Wallet tests including the production pass packager, syntax/whitespace and an exact before/after front-model comparison. Downloaded the currently deployed owner's pass and verified its signature and all six images against the already-deployed opaque black assets. The screenshot still displays the original white-backed icon, consistent with Wallet retaining an old icon cache; on-device cache refresh remains necessary to confirm. Reference: https://help.passkit.com/en/articles/2214902-optimizing-images . No new deployment, notifications, enrollment changes, commit or push in this follow-up.


### Notification-only deployment — 2026-12-09

User approved deployment, commit and push. Updated downloadWalletPass, walletPassWebService, adminWalletCard and syncWalletBooking from each function's current production archive; all four ACTIVE with configuration preserved. No Hosting release or artwork changes. Verified 121 tests in an isolated commit tree and executed the actual packaged trigger callbacks against synthetic pending/approval events (no live bookings), confirming no queued update for pending creation and confirmation on approval. Final live signed card verified with organizationName MexiCard, valid cryptographic signature and unchanged six artwork images. Exactly one enabled enrollment still matches the owner's admin account. Requested only that owner's card refresh, update cursor 15; physical notification-title/icon-cache presentation remains for the owner to check. Audit: `/tmp/mexicard-notifications-release/`.


### 2026-12-09 — Average-frequency haircut reminders (deployed)

`sendWalletFrequencyReminders` runs at 09:00 Australia/Brisbane daily. For installed, enabled Wallet clients, it queues “You're due for a haircut! Book your next visit at Mexi Cuts.” on or after their last visit plus their average interval, rounded up to a whole day. Distinct Brisbane visit days and the February 14 tracking cutoff match admin frequency stats; fewer than two visits means no reminder. Approved past bookings (including legacy missing-status bookings) count as visits, matching the existing app's completion convention. Cancelled/rejected/pending past bookings do not count.

Future approved bookings or pending requests suppress reminders. Global Wallet enablement, per-client enrollment, existing user/pass and a matching registration with a usable device token are required. Set `settings/wallet.frequencyRemindersEnabled` to false to disable this job independently. No SMS fallback or new client enrollment is introduced.

The transaction reads booking history and gates together, persists the last-visit cycle and advances the pass cursor atomically. Retries skip already-claimed cycles; a new completed visit enables a new cycle. APNs delivery uses the existing retrying `pushWalletPassUpdate` worker. The card's existing booking action opens the booking page; the notification field contains readable text rather than an internal cycle identifier. Apple controls alert presentation.

Release scope: new scheduled function plus updated pass-serving functions (`downloadWalletPass`, `walletPassWebService`, `adminWalletCard`). No Hosting update needed. All four functions are ACTIVE and the daily scheduler is ENABLED; production source bytes and existing function configuration verified. The isolated five-file commit passes 48 Wallet/visit tests. The concurrent signing-identity guard and current artwork were preserved in the deployment. No reminder has been sent yet: the verified Matias Olivera admin account currently has no registered device for its replacement MexiCard. Manual test awaits installation. Audit: `/tmp/mexicard-frequency-release/`.
