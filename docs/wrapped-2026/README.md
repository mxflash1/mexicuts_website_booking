# MexiCuts Wrapped 2026

A two-screen, account-only recap following the supplied reMarkable sketches. The first screen shows visits this year; its right arrow reveals average weeks between visits. The Wrapped pill sits beside the logo. It is available for seven days from the first eligible signed-in page load, with one automatic popup per account, including across devices. Back, Done, Close, Escape, keyboard arrows and horizontal swipe are supported. Motion respects reduced-motion settings.

## Counting and eligibility

- At least two approved past visits on different Brisbane calendar dates in 2026. Status-less legacy records follow the existing leaderboard convention and count as approved. Pending, rejected, cancelled, future, malformed and out-of-year appointments do not count.
- The data model does not verify physical attendance: approved past bookings are the existing proxy. Unlinked guest visits cannot be included until linked to the account. This feature does not modify booking history.
- Average frequency is elapsed time between the first and last qualifying visit divided by the number of gaps, displayed in weeks (with days for clarity).
- The recap is a snapshot through first view, capped at the end of 2026. Its date range is visible. It is not a forecast of the full year.
- Launch: 3 December 2026 Brisbane time. New recaps can start through 31 January 2027; already-started recaps finish their full seven-day window. Change the constants in `wrapped-stats.js` if the campaign dates change.
- `users/{uid}.wrapped2026` stores the snapshot and server-timestamped `firstSeenAt`. A transaction prevents concurrent initializations resetting the week. Later visits read the saved snapshot and do not reread booking history. No browser-local persistence fallback silently restarts the week. Network failure leaves booking usable and retries on a subsequent signed-in page load.
- Only `bookings.where('userId', '==', currentUid)` is read for the recap. Sign-out/account switching invalidates pending work and removes the prior customer's recap. Existing own-profile and own-booking rules support this without widening permissions.

## Leaderboard

The public page no longer mounts or loads the leaderboard. The existing admin page and scheduled calculations remain. The legacy collection name `leaderboardPublic` is retained to avoid a data migration, but listing and other-customer reads are **admin-only**. Wrapped shows only the signed-in customer’s own rank, as detailed below.

## Verification

- `npm test`: 53 tests passing, including 12 Wrapped tests covering calculations, eligibility, day deduplication, expiry, returning sessions, sign-out races, and removal of the public leaderboard.
- JavaScript syntax checks and scoped diff whitespace checks passed.
- Chromium fixture checks at 320, 390 and 1440 pixels: both screens, no horizontal overflow, arrow navigation, Done, reopening, Escape and sign-out. Screenshots in this directory use fictional data, not real customer records. Images were visually inspected; global heading/hover style collisions were corrected.
- Browser fixture isolates Firebase and uses an in-memory account. No production reads or writes were made for testing. The fixture runner is `/tmp/mexicuts-browser-check/wrapped.cjs` in this local workspace.
- Firestore emulator authorization tests were **not run**: no Java runtime is installed. Before release, verify anonymous reads and ordinary-user leaderboard listing/other-user reads are denied, own-document reads and admin leaderboard reads succeed, and a signed-in customer can persist their own recap. Rules use the existing `isAdmin()` predicate.

## Release scope

Only Wrapped additions and public-leaderboard removal in `public/index.html`, auth lifecycle events in `public/js/auth.js`, the scoped leaderboard access rules in `firestore.rules`, new `public/js/wrapped*.js`, `public/css/wrapped.css`, and this documentation/preview directory belong to this task. The working tree already contains unrelated Wallet, admin and site changes. In particular, stage only this task's hunks in index.html and firestore.rules; do not deploy their unrelated edits.

Current branch: `agent/publish-mexicuts-updates`. Remote: `origin`, `https://github.com/mxflash1/mexicuts_website_booking.git`. Production deployment is recorded below; GitHub commit/push remains pending. Release needs the scoped customer HTML/auth/CSS/JS and the leaderboard rule, preserving other live files and rules. No Cloud Functions deployment is required.

## Current design and sharing

Updated to the supplied Spotify references: textured charcoal, lavender type, lime highlights, cyan/violet/green light at the edges, matching dark Wrapped pill, and circular arrow/close/share controls. Only the essentials remain on screen: visits, own frequency rank, average weeks and the covered dates. The background is an original procedural SVG, not Spotify artwork or branding.

The sole share icon prepares a 1080×1920 PNG in memory and invokes native file sharing on a user tap. No preview, download button, automatic download, or extra sharing instructions are shown. Unsupported browsers get a brief message; cancellation is silent; errors allow retry. Native targets depend on the phone, browser and installed apps, so direct Instagram/TikTok delivery cannot be guaranteed. Native customer sharing has not been tested on a real phone; promotional posts are recorded below.

Ranking reads only `leaderboardPublic/{currentUid}`. Rules permit authenticated customers to get their own document, but only admins may list the leaderboard or read another customer's entry. Rank follows the existing daily frequency ranking (visits since 14 February 2026, lower average interval ranks higher), not annual visit-count ranking. Annual visits/frequency still use 2026 account-linked history. New snapshots store rank at first view; pre-ranking snapshots fetch the current own rank. Missing or unreadable ranks are omitted rather than invented. The existing backend publishes the top 100 only.

Verification: 53 Node tests pass; Chromium checks cover both screens at 320/390/1440px, rank rendering, navigation, expiry/session behaviours, actual share PNG creation/dimensions, mocked native success/cancel/failure/unsupported cases, zero downloads in every case, and sign-out cleanup. The local preview server initially lacked an SVG MIME type; this was corrected and all browser tests rerun successfully. Actual device share targets and Firestore rules emulator remain unverified (Java unavailable). See `share-card.png` and `share-controls.png` for fictional customer examples. Browser test scripts remain under `/tmp/mexicuts-browser-check/`.

The release scope now additionally includes `public/images/wrapped-aura.svg`, `public/js/wrapped-share.js`, and the scoped own-document read rule. No Cloud Functions changes are needed. Production deployment is recorded below; GitHub commit/push remains pending.

## Production launch, 3 December 2026

User explicitly approved global deployment. Released seven scoped files to Firebase Hosting version `9dba3de0a1310d1a` and activated ruleset `3d39d3aa-bccc-4e33-a0fc-d32a99eb1958`. The release was built from the existing production HTML/auth script and manifest, applying only Wrapped changes and preserving all other live assets/configuration. Live Firestore source was patched only for leaderboard access. The 38-file previous manifest and previous ruleset were saved for rollback under `/tmp/mexicuts-wrapped-release/`. Auth script URL now includes `?v=wrapped2026` to avoid stale cached auth lifecycle code.

Verified seven exact file byte matches on both mexicuts-booking.web.app and mexicuts.au, full manifest preservation, active ruleset readback, and browser fixture flows using the exact release package at 320/390/1440px. Firebase Rules REST simulation passed all nine cases: anonymous/other-customer rank denied, own-rank allowed, ordinary-customer listing denied, admin listing/get allowed, customer rank edits denied, own profile read/update allowed. This supersedes the earlier unavailable-emulator limitation; no customer data was changed by those simulations. Existing eligibility (2+ distinct approved past visit days), account requirement, and seven-day window remain. No GitHub commit or push was performed.

## Promotional artwork and publication

Final reviewed PNG drafts:
- `social-drafts/instagram.png`: 1080 × 1350 portrait post.
- `social-drafts/tiktok.png`: 1080 × 1920 photo post.

Caption for both:
> Your MexiCuts Wrapped is here. ✂️ Your visits, your rank, your rhythm. Sign in at mexicuts.au, check yours and share it.
> 2+ visits this year to unlock. #MexiCuts #Wrapped2026 #SunshineCoast

Editable Canva concepts were also created: [Instagram](https://canva.link/ndxriy6u1qgtqt7) and [TikTok](https://canva.link/bexr3rcx6o6fm60). Canva generated incorrect canvas sizes (1080×1440 and 480×672), blocked Resize at its free quota, and returned no thumbnails for visual review. Therefore the final correctly sized, visually inspected PNGs were rendered directly from the approved site artwork. Canva versions are optional editable concepts, not the final verified exports. Canva did not supply an upgrade URL in its quota error. These Canva concepts were not published. The approved artwork was published through Metricool as recorded below.

Live signed-out mobile smoke check passed on mexicuts.au: auth initialized, booking form retained, Wrapped code loaded, Wrapped hidden for guests, public leaderboard absent, and zero browser page errors.

## Published promotional posts

On 3 December 2026, following explicit approval, Metricool confirmed both posts as PUBLISHED:

- Instagram: https://www.instagram.com/p/DgeKxGWCsVg/
- TikTok: https://www.tiktok.com/@mexi_cuts/video/7714915675013254401

Published caption: “Your MexiCuts Wrapped is here ✂️ Your visits, your rank, your rhythm. Sign in at mexicuts.au, check yours and share it. #MexiCuts #Wrapped2026”

Instagram used the approved 1080×1350 PNG. TikTok rejected PNG; the same 1080×1920 artwork was converted to JPEG through Cloudinary and the failed post was updated, without creating a duplicate.
