# MexiSuite Assistant coverage · 2 January 2027

The Mac and iPhone host the same gateway page. The installed private chat route verifies the owner and calls businessTurn. It bypasses the legacy privateTurn and clientDraft fallback. Inbox requests use a local parser and observed business conversations. T3 selects structured Admin and Studio operations. The server validates proposals and the owner reviews them on screen. A request ID retrieves a result without resubmitting the request.

## Inbox

| Owner request | Behaviour |
| --- | --- |
| Who needs a reply? / Show pending Instagram requests | Active business tickets, excluding explicitly archived chats |
| Search Inbox for Friday / Show archived chats | Saved previews and per-channel history, limited to 25 conversations in a response |
| Show Instagram messages from Alex | One exact chat or linked client, up to 30 entries when unique |
| Reply to Alex on TikTok: Can you come at four? | Manual preview with exact body and destination |
| iMessage Alex Smith: See you Friday | Existing conversation or one verified booking contact |
| Reply: Revised wording | Bound to the selected conversation version. Review edits replaces the prior approval |
| Archive Instagram chat with Alex / Restore Instagram chat with Alex | One channel at a time. New incoming business activity can return a chat |
| Reveal Instagram chat with Alex | Review before opening a hidden preview that may mark a chat read |
| Link Instagram Alex to Alex Smith / Unlink Instagram Alex from Alex Smith | Explicit client link. Unlink first before moving an existing link |
| Add extra contact Instagram @alex to Alex Smith / Remove extra contact Instagram @alex from Alex Smith | Changes Inbox metadata only |
| Show extra contacts for Alex Smith | Saved additional destinations |
| Decline matches for Instagram Alex / Restore matches for Instagram Alex | Manual suggestion review |

The parser recognises these patterns and variations. It does not generate a reply from incoming text. History is limited to observed business traffic. The native Inbox remains available for grouped actions, draft recovery and delivery checks. SMS and the paid Twilio number are excluded. Private content is rendered as text and omitted from Assistant history. Check the provider when delivery is uncertain.

## Admin

- Calendar and reports cover bookings, pending requests, openings, inactive clients, outstanding payments, paid revenue, public rankings and website service prices.
- Accounts support lookup, approval, pending rejection, contact changes, linking matching guest bookings, Wallet status and invitation settings.
- Appointments support creation, acceptance, rejection, future unpaid cancellation, moves, booking contact changes, notes, service changes, unpaid price changes, attendance, cash or card method, method reset and recording money received. Changing service keeps price and duration unchanged.
- Availability supports weekly hours, lunch, date overrides, date resets and full or partial blocks. Scheduling uses Brisbane time.
- Use authenticated Admin for permanent account deletion, destructive payment-row deletion, Wallet pass download, card refresh or personal push, and any manual payment reconciliation. No card charge or developer test payment operation is exposed. Website-wide menu edits require website changes.

## Studio

- Read jobs, templates, references, tracks, imports, clips, ideas, calendar, Stories, series, weekly drafts and measured Reel results. Media queries filter titles or IDs.
- Create edits, reuse templates, change briefs, completed dates, stage labels, clip notes, audio and caption style. Submit, revise, retry, approve, trash and restore. Publish or schedule an approved version with explicit platforms. Rescheduling uses Studio's queued request.
- Manage ideas and daily eligibility, create a private daily edit, import or retry references, select default audio, enable or disable caption presets, change default captions, refresh schedules and manage haircut calendar entries.
- Review Story takes, category and audio, approve, reject, restore, refresh, publish explicitly or mark an already added Highlight. Approve series and review, request changes, retry or reject weekly drafts. Weekly automation is unchanged.
- Use Studio for device file selection and upload, visual playback and manual editing, account connection, audio import and retry, reference analysis retry and operating the Instagram Highlight assistant. A scheduled or queued action does not prove publication.

## Recovery and checks

The planner validates project, approval mode, idle state and thread identity before each request. Replacing the configured thread in the same project is picked up on the next turn. Only six bounded non-private history entries accompany the request. There is no persistent cross-device conversation summary. Give the exact record ID again when a reference is unclear.

Control approvals are single-use and expire after five minutes or a gateway restart. A local restricted JSONL journal stores a digest, execution phase and time, without payloads. Returned means the handler returned, including refusals. Inspect the displayed result and live record to determine the outcome. Booking creation and acceptance retain their transactional Firestore receipts. Never retry uncertain external actions from a transcript.

Run the backend suite with JARVIS_MEDIA_TEST=1 and node --test *.test.mjs. Run browser-social.cjs and browser-suite-inbox.cjs with PLAYWRIGHT_MODULE pointing to the installed Playwright package. Both browser checks intercept provider or Assistant writes. Check the installed app by reopening Assistant, reading a known thread, editing a draft and cancelling. Confirm actual delivery only during an intended business send.

## Haircut calls · build 18

Only a registered, voice-enabled MexiSuite iPhone receives VoIP calls. A fresh urgent business ticket triggers a live check of today's approved Brisbane appointments. No-shows are excluded. Calls use a three-minute cooldown and a persisted attempt flag. Other alerts and failed call attempts use the existing notification route. The owner can request a test call through Assistant under the same appointment gate.

The call starts with a generic greeting. A private owner request resolves the exact ticket only when asked. Calls use the Assistant read path with bounded history and cannot issue write approvals. Next client and time remaining use direct Admin reads. Speech recognition and spoken playback run on the phone, using on-device recognition where supported.
