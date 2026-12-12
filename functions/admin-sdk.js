'use strict';
// Firebase Admin 14 exposes services through modular entry points. Keep the
// existing injected service shape used by booking and Wallet domain helpers.
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
module.exports = {
  initializeApp,
  auth: getAuth,
  firestore: Object.assign(getFirestore, { FieldValue, Timestamp })
};
