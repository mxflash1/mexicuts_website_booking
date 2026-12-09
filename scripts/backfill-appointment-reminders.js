'use strict';

// Run once during migration; defaults to a read-only preview. Never sends SMS.
const { createRequire } = require('node:module');
const path = require('node:path');
const requireFunctions = createRequire(path.join(__dirname, '../functions/package.json'));
const admin = requireFunctions('firebase-admin');
const { getFunctions } = requireFunctions('firebase-admin/functions');
const { createReminderService, planFor } = require('../functions/reminders/service');

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Usage: node scripts/backfill-appointment-reminders.js --project PROJECT [--service-account EMAIL --apply]');
    console.log('Uses Application Default Credentials. Without --apply, only previews eligibility.');
    return;
  }
  const value = flag => args[args.indexOf(flag) + 1];
  const projectId = args.includes('--project') && value('--project');
  const apply = args.includes('--apply');
  const serviceAccountId = args.includes('--service-account') && value('--service-account');
  if (!projectId || projectId.startsWith('--')) throw new Error('Explicit --project is required');
  if (apply && (!serviceAccountId || !serviceAccountId.endsWith('.gserviceaccount.com'))) {
    throw new Error('--apply requires --service-account for authenticated task invocation');
  }
  admin.initializeApp({ projectId, ...(serviceAccountId ? { serviceAccountId } : {}) });
  const db = admin.firestore();
  const service = createReminderService({ db,
    queue: getFunctions().taskQueue('locations/us-central1/functions/sendAppointmentReminder'),
    sendSms: () => { throw new Error('Backfill must never send SMS'); }
  });
  let cursor, scanned = 0, eligible = 0;
  for (;;) {
    let query = db.collection('bookings').orderBy(admin.firestore.FieldPath.documentId()).limit(200)
      .select('timeSlot', 'phone', 'status', 'reminderSent', 'reminderTimeSlot');
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    for (const doc of page.docs) {
      scanned++;
      const booking = doc.data();
      const sent = booking.reminderSent && (!booking.reminderTimeSlot || booking.reminderTimeSlot === booking.timeSlot);
      if (planFor(booking, Date.now()) && !sent) {
        eligible++;
        // sync rereads the live booking transactionally to handle concurrent edits.
        if (apply) await service.sync(doc.id);
      }
    }
    cursor = page.docs.at(-1);
  }
  console.log(JSON.stringify({ projectId, mode: apply ? 'enqueued' : 'preview', scanned, eligible }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
