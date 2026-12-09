'use strict';

const fs = require('fs');
const path = require('path');
const { PKPass } = require('passkit-generator');
const { deriveBookingState } = require('./booking-state');
const { buildStoreCardModel } = require('./pass-model');
const { createActionToken, deriveAuthenticationToken } = require('./security');
const { getOrCreatePassIdentity, markPassDownloaded } = require('./repository');

const { REMINDER_MESSAGE, frequencyReminderPlan } = require('./frequency-reminders');

const ASSET_DIR = path.join(__dirname, 'assets');

function requiredConfiguration(environment = process.env) {
  const configuration = {
    passTypeIdentifier: environment.APPLE_WALLET_PASS_TYPE_ID,
    teamIdentifier: environment.APPLE_WALLET_TEAM_ID,
    authSecret: environment.WALLET_AUTH_SECRET,
    actionSecret: environment.WALLET_ACTION_SECRET,
    webServiceURL: environment.WALLET_WEB_SERVICE_URL || 'https://us-central1-mexicuts-booking.cloudfunctions.net/walletPassWebService',
    siteURL: environment.WALLET_SITE_URL || 'https://mexicuts.au/',
    defaultBarber: environment.WALLET_DEFAULT_BARBER || 'Matias',
    location: environment.WALLET_LOCATION || '6 Rosella Tce, Peregian Springs',
    showVisitCount: environment.WALLET_SHOW_VISIT_COUNT === 'true'
  };
  const missing = ['passTypeIdentifier', 'teamIdentifier', 'authSecret', 'actionSecret']
    .filter(key => !configuration[key]);
  if (missing.length) throw new Error(`Missing Wallet configuration: ${missing.join(', ')}`);
  return configuration;
}

function buildActions({ clientId, bookingState, configuration, now = new Date() }) {
  const expiry = Math.floor(now.getTime() / 1000) + 30 * 24 * 60 * 60;
  if (bookingState.kind !== 'upcoming') {
    const token = createActionToken({ clientId, action: 'book', exp: expiry }, configuration.actionSecret);
    return [{ type: 'book', url: `${configuration.siteURL}?walletAction=${encodeURIComponent(token)}#booking` }];
  }
  const bookingId = bookingState.nextAppointment.id;
  return ['reschedule', 'cancel'].map(action => {
    const token = createActionToken({ clientId, bookingId, action, exp: expiry }, configuration.actionSecret);
    return { type: action, bookingId, url: `${configuration.siteURL}?manage=booking&walletAction=${encodeURIComponent(token)}#manage-booking` };
  });
}

function buildNotificationState(passIdentity, bookingState) {
  const type = String(passIdentity.lastNotificationType || '');
  if (!type) return null;
  const target = passIdentity.lastBookingId
    ? (bookingState.upcomingAppointments || []).find(booking => booking.id === passIdentity.lastBookingId) ||
      (bookingState.nextAppointment?.id === passIdentity.lastBookingId ? bookingState.nextAppointment : null)
    : bookingState.nextAppointment;
  if (type.startsWith('booking-confirmation:') && target) {
    const appointment = target.appointmentAt;
    const date = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Brisbane', weekday: 'long', day: 'numeric', month: 'long'
    }).format(appointment);
    const time = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit'
    }).format(appointment);
    return { value: `Booking confirmed for ${date} at ${time}.`, changeMessage: '%@' };
  }
  if (type.startsWith('booking-rescheduled:') && target) {
    const time = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit'
    }).format(target.appointmentAt);
    return { value: `Your appointment has moved to ${new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short' }).format(target.appointmentAt)} at ${time}.`, changeMessage: '%@' };
  }
  if (type.startsWith('appointment-24h:') && target) {
    const time = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit'
    }).format(target.appointmentAt);
    return { value: `Reminder: Your haircut is on ${new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short' }).format(target.appointmentAt)} at ${time}.`, changeMessage: '%@' };
  }
  if (type.startsWith('booking-cancelled:')) return { value: 'An appointment was cancelled. Check your current card for your next visit.', changeMessage: '%@' };
  if (type.startsWith('booking-rejected:')) return { value: 'Your booking request was declined. Please choose another appointment.', changeMessage: '%@' };
  if (type.startsWith('booking-pending:')) return { value: 'Awaiting approval' };
  if (type.startsWith('frequency:')) {
    if (bookingState.nextAppointment) return { value: 'Current' };
    const due = new Date(passIdentity.frequencyReminderDueAt || type.slice('frequency:'.length));
    const dueLabel = Number.isNaN(due.getTime()) ? '' : new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Brisbane', day: 'numeric', month: 'long', year: 'numeric'
    }).format(due);
    return { value: `${REMINDER_MESSAGE}${dueLabel ? ` Due from ${dueLabel}.` : ''}`, changeMessage: REMINDER_MESSAGE };
  }
  return { value: 'Current' };
}

async function loadClientPassContext(db, admin, clientId, environment = process.env) {
  const configuration = requiredConfiguration(environment);
  const clientSnapshot = await db.collection('users').doc(clientId).get();
  if (!clientSnapshot.exists) throw new Error('CLIENT_NOT_FOUND');
  const bookingSnapshot = await db.collection('bookings').where('userId', '==', clientId).get();
  const bookings = bookingSnapshot.docs.map(document => ({ id: document.id, ...document.data() }));
  const bookingState = deriveBookingState(bookings);
  const authenticationToken = deriveAuthenticationToken(clientId, configuration.authSecret);
  const passIdentity = await getOrCreatePassIdentity(db, admin, {
    clientId,
    passTypeIdentifier: configuration.passTypeIdentifier,
    authenticationToken
  });
  const actions = buildActions({ clientId, bookingState, configuration });
  const reminderPlan = String(passIdentity.lastNotificationType || '').startsWith('frequency:')
    ? frequencyReminderPlan(bookings) : null;
  const staleFrequencyReminder = String(passIdentity.lastNotificationType || '').startsWith('frequency:') &&
    reminderPlan?.cycle !== passIdentity.lastNotificationType;
  const notificationState = staleFrequencyReminder ? null : buildNotificationState(passIdentity, bookingState);
  return {
    client: { id: clientId, ...clientSnapshot.data() },
    bookingState,
    passIdentity,
    actions,
    configuration,
    notificationState
  };
}

function readAssets() {
  const names = ['icon.png', 'icon@2x.png', 'icon@3x.png', 'logo.png', 'logo@2x.png', 'logo@3x.png'];
  return Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(ASSET_DIR, name))]));
}

function readCertificates(environment = process.env) {
  const required = ['APPLE_WALLET_WWDR_CERT_BASE64', 'APPLE_WALLET_SIGNER_CERT_BASE64', 'APPLE_WALLET_SIGNER_KEY_BASE64'];
  const missing = required.filter(name => !environment[name]);
  if (missing.length) throw new Error(`Missing Wallet signing material: ${missing.join(', ')}`);
  return {
    wwdr: Buffer.from(environment.APPLE_WALLET_WWDR_CERT_BASE64, 'base64'),
    signerCert: Buffer.from(environment.APPLE_WALLET_SIGNER_CERT_BASE64, 'base64'),
    signerKey: Buffer.from(environment.APPLE_WALLET_SIGNER_KEY_BASE64, 'base64'),
    signerKeyPassphrase: environment.APPLE_WALLET_SIGNER_KEY_PASSPHRASE || undefined
  };
}

async function generateSignedPass(db, admin, clientId, environment = process.env) {
  const context = await loadClientPassContext(db, admin, clientId, environment);
  const model = buildStoreCardModel(context);
  const pass = new PKPass({
    ...readAssets(),
    'pass.json': Buffer.from(JSON.stringify(model))
  }, readCertificates(environment));
  const buffer = pass.getAsBuffer();
  await markPassDownloaded(db, clientId, admin);
  return { buffer, model, context };
}

module.exports = {
  buildActions,
  buildNotificationState,
  generateSignedPass,
  loadClientPassContext,
  readCertificates,
  requiredConfiguration
};
