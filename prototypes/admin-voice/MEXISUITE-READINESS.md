# MexiSuite readiness · 2 January 2027

## Live boundaries

Owner chat runs through T3. Current records determine each preview. A confirmation expires after five minutes, is tied to the owner and can be spent only once. Restarting the gateway invalidates it. Ask for a new preview after a context reset. The Inbox alone handles manual messages. The monitor only sends alerts to the owner.

## Admin audit

| Surface | Assistant operations | Keep in the Admin interface |
|---|---|---|
| Calendar | Read appointments, openings and pending requests. Create, accept, decline, move, edit booking contact, append notes, cancel future unpaid appointments. | Resolve paid or past cancellations and review any client notifications. Deletion triggers Admin cancellation processing. |
| Availability | Block or unblock a day or interval. Override a date, reset hours, set recurring hours or lunch. | Inspect the calendar when changing a day with existing bookings. They remain booked. |
| Clients | Count, find, approve, decline a pending signup, update a name or phone, link matching guest bookings after verifying control of the number. | Permanent account deletion, account authentication, Wallet passes, invitations and client messages. |
| Payments | Read paid revenue by appointment date. Outstanding means started and approved, excluding no-shows and fully settled rows. Update price on unpaid bookings, record method or payment received, mark or undo a no-show. | Charging cards, refunds, bulk edits and orphan sheet reconciliation. Payment confirmation records an existing payment. If sheet sync fails after a database write, reconcile before attempting anything else. |
| Reports | Inactive clients, booking counts and payment summaries. | A visit inferred from bookings is not verified attendance. |

## Studio audit

| Surface | Assistant operations | Keep in the Studio interface |
|---|---|---|
| Library | Find templates, create a draft from a creative or haircut reference, import an Instagram reference, retry import, set a soundtrack or caption style. | Preview and upload local media. Manage account connections and rights. |
| Edits | Create a brief, list and label clips, exclude a take, submit, revise, retry, approve, change track or caption style, move eligible edits to trash and restore. | Select files and visually review the cut, source footage, audio and captions. |
| Planning | Save, update, archive and restore ideas. Toggle daily eligibility, request a daily edit, add or remove haircut calendar entries, sync the schedule. | Resolve external schedule conflicts and configure recurring production. |
| Publishing | Schedule, reschedule or publish an explicitly requested, approved edit. Review or approve a complete series plan. | Review destinations before confirming a series. Trial-only scheduling stays behind the existing verification gate. |
| Stories | List, select takes, mute or restore original sound, categorise, approve, reject, restore, refresh and explicitly publish an approved Story. | Check visuals, Instagram sign-in, Highlights and final placement. |
| Weekly drafts | List, accept, reject, retry or request changes using the current version. | Separate scheduling approval through the Reel calendar. |
| Results | Rank the last 30 days of Instagram Reels by measured interactions with views as tie-break. Preview and save a related idea by rank or shortcode. | Missing measurements remain unknown. Scheduling data is never treated as performance. |

## Recovery and verification

- The phone and desktop show observed work messages, up to 30 entries per conversation over 30 days. The open queue retains up to 40 tickets for seven days. SMS history comes from the current provider window. Social monitoring is limited by what the signed-in provider exposes. Repeated previews need a message ID or visible change such as a new unread transition.
- Local drafts expire after seven days. Check the original conversation before discarding an uncertain send. No background resend. A submitted reply does not prove delivery.
- The launch agent checks every minute and suppresses repeat alerts for the same continuous failure. Check the private watch.json, social-inbox.json lastScan and watch-error.log under the voice data directory. A stopped or disconnected server cannot send its own alert. Re-enable Full Disk Access after re-signing Jarvis Inbox if required.
- The next morning claim is recorded in state.json under briefChecks. Check attempts and APNs acknowledgement separately. From Monday 11 January 2027, compare each weekly-check file against the three original calendar slots and any pre-existing Studio receipts. An already occupied slot may be correctly skipped.
- Run python3 suite-backup.py from the voice project for a private verified source overlay. Its manifest identifies the base commits and every included file outside HEAD. Use --strict to fail on differences. Restore into separate checkouts at the listed commits, overlay booking and editor folders, verify hashes, install locked dependencies and test before switching services. Keep credentials, business data, phone tokens and signing identities outside Git. This archive is local and does not protect against loss of the server.
- Run JARVIS_MEDIA_TEST=1 npm test in the voice project, Admin interaction and booking tests in the booking repository and Studio tests in apps/web. Build the iPhone and desktop from the same Inbox.swift. On the server use install-helper.sh for initial installation or mac/install-watch.sh for just the watchdog. Never restore an old live queue over newer messages.
