# MexiCuts Jarvis

The live admin's bottom-right red orb opens a full-screen voice assistant. It reads real booking data, asks clarifying questions, and **saves real changes after an explicit confirmation**. The user approved live actions and iPhone access on December 4, 2026, superseding the original preview-only choice.

## Floor management

Say “Brief me”, “How’s tomorrow looking?”, “Who’s next?”, “Can I fit a 20 minute walk-in?”, “Find me a 30 minute break” or “I’m running 15 minutes behind”. Each shortcut uses a fresh authenticated snapshot in Brisbane time. Other requests use the existing interpreter. Recent services require a matching name and Australian mobile in the 30-day booking history. A booking is not proof of attendance.

A gap is an estimate, never a reservation. Delay estimates start at the next confirmed booking, absorb gaps and stop at protected time, pending holds or closing. Drafts can be copied in the updated interface. Jarvis does not send them, reschedule clients or monitor the calendar in the background. The hosted interface is a separate deployment from the private helper. Keep app.js, index.html and style.css in public/voice identical to these sources.

## Use on Mac or iPhone

1. Keep the Mac awake, online, and signed into Tailscale.
2. Turn on Tailscale on the iPhone (the existing Studio tailnet).
3. Open https://mexicuts.au/admin_mxcts2010.html and sign in as admin.
4. Tap the red orb, then **Speak**. Allow microphone/network access if requested. Keyboard input also works.
5. Review the client, booking time, service, amount and proposed action. Say **yes** or tap **Confirm and save**.

Supported changes: accept pending bookings, record cash received, and create manual appointments. Existing booking phone numbers are included in the authenticated voice context and can be reused for a new appointment. Multiple matching records with conflicting phone numbers require clarification. The interpreter plans these authorized actions; its tool sandbox does not limit the action service’s database permissions. Manual bookings collect name, Australian phone, service (Fade / Trim / Fade + Trim), price, date and an available time. Cancel dismisses an unconfirmed proposal. Once confirmed, closing voice mode does not undo an in-flight save. A connection error can have an uncertain result; retry the same confirmation to recover the persisted receipt without duplicating the change.

The iPhone uses HTTPS at `https://moliveracervantes-k6xvkl2.tail4df70c.ts.net:8443`, reachable only within the existing private tailnet. Studio's existing port 443 → 8787 mapping is unchanged. Voice uses port 8443 → 8796. No public Funnel was enabled. If the Mac sleeps or Tailscale is disconnected, voice is unavailable; ordinary admin controls keep working.

## Architecture and authorization

- `public/js/admin-voice-launcher.js` shows the orb only after Firebase confirms the admin claim. `public/voice/` hosts the assistant on the same origin as admin, including for Safari microphone/audio compatibility.
- The parent passes its current Firebase ID token only to its exact same-origin assistant frame. Source/origin checks protect messages. Tokens stay in memory, never URLs or local storage. Token refresh events are relayed; reopen voice if the session expires.
- Every data, chat, audio and action request requires a cryptographically verified Firebase ID token, admin claim and revocation/disabled-account check, plus the per-process request token. Only exact MexiCuts origins are permitted by CORS. The bootstrap session endpoint returns no bookings, credentials or user data.
- The Mac helper reads bookings from the last 30 days onward plus dated availability using the configured local Firebase credential. Credentials never leave the server. The Codex helper interprets requests and proposes schema-constrained actions; it cannot execute booking actions itself.
- Proposals are bound to the authenticated admin and expire after five minutes. Confirmation accepts an opaque action ID, not client-supplied booking updates. Transactions re-read bookings/settings, reject stale data and conflicts, and atomically record booking changes, slot reservations and an `adminVoiceActions` receipt. Receipts make retries idempotent, including after restarts. A different user cannot confirm a proposal or read another user's receipt.
- Cash writes payment status/method atomically, then invokes the existing payment-sheet method/date flow once. If that request fails, the booking remains saved and the UI flags sheet sync for review. Existing payment-sheet code does not guarantee row-level confirmation; check Payments if needed.
- Existing booking triggers can send the normal notifications for creation/approval. No test requests were applied to real customer bookings during implementation.
- Saved records are re-read by the existing authenticated admin client to refresh Calendar, Pending and Payments.

## Speech and iPhone

Kokoro-82M (`af_heart`, US English) runs on the Mac via kokoro-onnx 0.6.1. Speech generation does not use a cloud voice API. Input speech recognition still uses the browser's recognition service and may be processed remotely. Codex request interpretation uses the existing signed-in Codex account. This is not a fully offline assistant.

The same-origin frame and tap-unlocked Web Audio context support Safari playback; interrupted audio can be resumed by tapping Speak/Voice on. Keyboard fallback is available when browser speech recognition is unavailable or denied. Physical iPhone microphone/permission behaviour still requires the user's device check; Chromium and WebKit mobile browser flows are automated. Sources: https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition and https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/state .

Kokoro downloads: https://github.com/thewh1teagle/kokoro-onnx and https://huggingface.co/hexgrad/Kokoro-82M . Model Apache-2.0, runtime wrapper MIT. Model/voice files total 353,719,767 bytes and are SHA-256 verified. Speech returns in-memory WAV audio, is limited to 2,500 characters, and is not stored by the helper. End/interrupt discards late audio. Example synthesis: 5.7-second reply generated in ~3.5 seconds on this Mac.

## Install / update

```sh
sh prototypes/admin-voice/install-voice.sh
sh prototypes/admin-voice/install-helper.sh
# Existing Studio configuration must be preserved:
tailscale serve --bg --https=8443 http://127.0.0.1:8796
```

Runtime/model files are in `~/.local/share/mexicuts-voice/`, outside Git and Hosting. The installed helper uses its own dependencies and is managed by `~/Library/LaunchAgents/com.mexicuts.voice-helper.plist`. It starts at login and restarts after failure. Logs: `helper.log` and `helper-error.log` in the data directory. Re-run `install-helper.sh` after changing server source. `MEXICUTS_CODEX_BIN` points to the installed Codex executable; update the agent if that location changes. `GOOGLE_APPLICATION_CREDENTIALS` can select a Firebase credential file; otherwise one CLI application-default file is discovered under `~/.config/firebase/`.

Stop: `launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.mexicuts.voice-helper.plist`.
Start: `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.mexicuts.voice-helper.plist`.
Remove only voice routing: `tailscale serve --https=8443 off` (do not reset Studio's mapping).

## Checks

```sh
node --test prototypes/admin-voice/*.test.mjs
PLAYWRIGHT_MODULE=/path/to/playwright node prototypes/admin-voice/browser-live.cjs
```

Transaction tests use an isolated in-memory database and cover stale/expired/cross-user confirmations, duplicates, atomic saves, slot conflicts, and concurrent creates. Browser tests use synthetic authenticated responses and never call live write endpoints. They cover same-origin expansion, authenticated requests, explicit confirmation, mobile layout, Web Audio playback, collapse and logout in Chromium/WebKit. Live read-only checks verify the private HTTPS endpoint, auth rejection, CORS, Firestore and Firebase Auth access. Physical iPhone and real customer mutation tests are intentionally not claimed.

## Private Jarvis app

Open the private HTTPS helper at `/jarvis/` with Tailscale connected. Use Safari → Share → Add to Home Screen, then sign in with the existing owner mobile and password. The private app verifies the revoked-token check, admin claim and owner identity on every personal API request. It uses Firebase Auth, the existing shop assistant, local project overview notes and the configured Twilio shop number. Project questions and requested SMS drafts go through the signed-in Codex helper. The project list uses up to twelve recently dated notes, so verify dates against the work itself.

Only the installed helper at the default path and port runs the minute timer. The owner mobile lives outside Git in `~/.local/share/mexicuts-voice/owner-mobile` as one E.164 number, mode 0600, matched against the owner login. Protect the adjacent `personal/state.json` file. It stores private push keys, subscriptions, temporary reply authorisations, deduplication markers and send receipts. Keep one active instance. A restart preserves the markers.

The morning alert is due at 8 am Brisbane, with catch-up before 10. The separate personal briefing automation is managed independently. New shop SMS alerts default to SMS with a short preview and a 15-minute single-use code. Reply from the owner's mobile with SEND, the code, then the exact text. A new message or an outgoing reply in the same thread invalidates the old target. The authenticated app also supports dictation, drafting, dismissal and confirmed replies. Push replaces ordinary SMS alerts while subscribed. Pause alerts in the app to suspend the helper timer. The owner can still use the inbox manually.

The timer checks the latest 30 Twilio messages and considers new incoming texts less than one hour old. The inbox checks up to 200 recent records, showing the latest inbound text per number if no later outbound text exists. Only the configured shop number is monitored. It sends at most three SMS previews per poll. A time-sensitive phrase from an approved booking contact within two hours before or 30 minutes after the appointment can trigger a one-way alert call, with a 30-minute cooldown. Calls contain no client details. No phone recording or live spoken response processing. Twilio charges may apply. A network failure after submission leaves the message locked against retries. Verify ambiguous delivery in Twilio before further action.

Run `npm test` and use `node browser-personal.cjs` with Playwright and the helper running for mobile fixture checks. Browser tests intercept personal actions. No live SMS or calls are needed.

### Private Jarvis voice and project window

The owner client requests British English from the installed Kokoro worker (75% George, 25% Fable, 0.98 speed). If local playback fails the reply stays on screen. The public admin still uses Heart. Speech recognition and general interpretation retain their existing processing paths.

Ask “Where’s my current project status?”, “How’s Portfolio going?” or select a project and ask “What’s next?” or “Any blockers?”. The private chat route reads Markdown overviews from Second Brain Projects and immediate subfolders, using the vault reader's link and size limits. Use a level-one title and a Status field or a Change log / Status log section with dated bullets or headings. Explicit Next step and Blockers fields appear alongside the latest three dated entries. These are note snapshots, not live repository checks. Selection is in memory. Project responses have no action or confirmation capability.
