# Scheduled appointment reminders

Each approved booking gets a Cloud Task scheduled for 24 hours before its appointment
(Brisbane time). Pending bookings wait for approval. Approval inside the final 24 hours
queues an immediate reminder; past appointments never send. SMS copy includes the actual
date/time so a delayed or same-day reminder does not incorrectly say “tomorrow”.

`functions/reminders/service.js` implements the state machine. `scheduleAppointmentReminder`
is a retry-enabled Firestore write trigger, independent of confirmation emails/SMS/Sheets.
It only reacts to appointment time, phone, approval status, or sent-marker changes. It reads
the live booking, not the potentially stale event body. Payment changes do no scheduling work.
`sendAppointmentReminder` is a private task queue function. No new dependencies are required.
The old `sendAppointmentReminders` every-minute scanner is removed from source.

State is stored in `appointmentReminders/{bookingId}`, implicitly denied to client SDKs by
Firestore rules. Payloads contain only booking ID, version and task ID, not customer details.
Cancellation/deletion makes a queued task a no-op; rescheduling creates a new version and
invalidates the old one. The old task may still run once and read that booking; there is no
collection polling. Phone changes also invalidate stale tasks. Existing legacy sent markers
are respected; moving an appointment resets its old sent marker.

Cloud Tasks allows scheduling up to 30 days ahead. A more distant appointment schedules a
28-day checkpoint that only requeues that appointment. Queue failures retry against persisted
state and deterministic task IDs, including checkpoint failures.

## Delivery guarantees and limits

A Firestore transaction reserves each send, suppressing concurrent/retried tasks. Twilio 429
rejections retry with backoff. Other definite 4xx rejections mark `failed`. Timeouts, 5xx errors,
or a process crash after reservation can leave `uncertain`/`sending` state. They require
operator reconciliation with Twilio; they are not blindly resent. SMS and Firestore cannot be
committed atomically, so this intentionally prefers avoiding duplicate customer SMS over an
unsupported exactly-once guarantee. A cancellation concurrent with an already-started Twilio
request cannot recall that SMS. Task dispatch may be delayed by outages/rate limits.

To recover uncertain/failed delivery, inspect Twilio first. If the message was accepted,
record its SID and sent status. If it was definitely not sent, an operator can reset the
state to pending and enqueue a fresh task ID. Do not merely reset the booking sent flag.
Alert on the worker's `Reminder needs delivery review` and `Reminder SMS failed` errors.

## Production cutover (not performed by the implementation)

Use a checkout containing only the approved reminder change. The working tree currently
also contains unrelated Wallet/website changes; do not deploy those accidentally.

1. Confirm billing works and enable Cloud Tasks API if necessary. Deploy only
   `functions:sendAppointmentReminder` first, then pause its Cloud Tasks queue
   `sendAppointmentReminder` in `us-central1` while preparing the cutover.
2. Grant the runtime service account Cloud Tasks Enqueuer on that queue and permission to
   act as the service account used for task OIDC. Grant that identity Cloud Run Invoker on
   `sendappointmentreminder`. Keep the endpoint private (no `allUsers`). The current default
   runtime identity is `738836577452-compute@developer.gserviceaccount.com`; verify at deploy.
   The worker needs enqueue permission too for long-horizon handoffs. Verify Cloud Tasks'
   service agent has its normal service-agent role. A backfill operator needs Firestore
   access, queue enqueue permission, and serviceAccountUser on the OIDC identity.
3. Deploy only `functions:scheduleAppointmentReminder`. With the queue paused, verify an
   approved test booking produces pending state and a task at the right timestamp. Use a
   designated test phone, not an arbitrary customer's booking.
4. Pause the old Scheduler job `firebase-schedule-sendAppointmentReminders-us-central1` and
   allow its in-flight execution to finish before any new task sends. Do not run both senders.
5. Preview and backfill upcoming unsent bookings once, using Application Default Credentials:

   ```sh
   node scripts/backfill-appointment-reminders.js --project mexicuts-booking
   node scripts/backfill-appointment-reminders.js --project mexicuts-booking --service-account 738836577452-compute@developer.gserviceaccount.com --apply
   ```

   Re-running is safe. It skips past/pending/invalid/already-reminded appointments and uses
   the existing task ID for pending state. The preview only reads bookings; `--apply` writes
   state and enqueues tasks, but never directly sends SMS. Review the preview before applying.
6. Resume the task queue. Verify a designated test delivery, cancellation, rescheduling,
   the OIDC invocation, and error/retry handling. Check existing upcoming bookings are queued.
7. Delete the old scheduled function and its Scheduler job after successful verification.
   Confirm no every-minute reminder job remains. The separate 15-minute completed-haircut
   payment workflow is unchanged. Do not use a broad Firebase deployment for this cutover.

Rollback: pause the new task queue and trigger before restoring the old scanner. Reconcile
any `sending`/`uncertain` delivery first. Successful new sends set the legacy `reminderSent`
flag, which the old scanner respects. Restoring old code also restores its logging cost.

## Verification

```sh
node --test functions/reminders/*.test.js
npm test
npm --prefix functions test
node --check functions/index.js
```

References: [Firebase task functions](https://firebase.google.com/docs/functions/task-functions),
[Cloud Tasks scheduling limits](https://docs.cloud.google.com/tasks/docs/quotas).
