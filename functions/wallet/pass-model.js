'use strict';

function actionField(action) {
  const labels = { book: 'Book appointment', reschedule: 'Reschedule appointment', cancel: 'Cancel appointment' };
  return {
    key: `action-${action.type}`,
    label: labels[action.type],
    value: action.url
  };
}

function formatDate(date) {
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Brisbane', weekday: 'short', day: 'numeric', month: 'short'
  }).format(date);
}

function formatTime(date) {
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Brisbane', hour: 'numeric', minute: '2-digit'
  }).format(date);
}

function buildStoreCardModel({
  client,
  passIdentity,
  bookingState,
  actions,
  configuration,
  notificationState = null
}) {
  const appointment = bookingState.nextAppointment || bookingState.lastCompletedAppointment;
  const hasUpcoming = bookingState.kind === 'upcoming';
  const barber = (appointment && appointment.barber) || configuration.defaultBarber || 'Matias';
  const visitCount = bookingState.completedAppointments.length;
  const primaryFields = appointment ? [{
    key: hasUpcoming ? 'next-appointment' : 'last-appointment',
    label: hasUpcoming ? 'NEXT APPOINTMENT' : 'LAST APPOINTMENT',
    value: formatDate(appointment.appointmentAt)
  }] : [{ key: 'membership', label: 'MEMBERSHIP', value: 'Mexi Cuts client' }];
  const secondaryFields = hasUpcoming ? [
    { key: 'appointment-time', label: 'TIME', value: formatTime(appointment.appointmentAt) },
    { key: 'barber', label: 'BARBER', value: barber }
  ] : [
    { key: 'barber', label: 'BARBER', value: barber },
    { key: 'appointment-status', label: 'STATUS', value: appointment ? 'Previous visit' : 'Member' }
  ];
  const auxiliaryFields = [
    { key: 'member-id', label: 'MEMBER', value: passIdentity.memberIdentifier },
    ...(configuration.showVisitCount ? [{ key: 'visit-count', label: 'VISITS', value: visitCount }] : [])
  ];
  const backFields = [
    { key: 'client-name', label: 'Client', value: client.name || 'Mexi Cuts client' },
    ...(hasUpcoming && configuration.location ? [{ key: 'location', label: 'Location', value: configuration.location }] : []),
    ...actions.map(actionField),
    { key: 'personal-message', label: 'A message from Mexi Cuts',
      value: passIdentity.personalMessageText ? `${passIdentity.personalMessageText}\n${new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(passIdentity.personalMessageSentMs))}` : 'Welcome to Mexi Cuts.',
      changeMessage: '%@' },
    {
      key: 'notification-state',
      label: 'Pass status',
      value: notificationState ? notificationState.value : 'Current',
      // Status-only updates must not produce generic Current/awaiting alerts.
      ...(notificationState?.changeMessage ? { changeMessage: notificationState.changeMessage } : {})
    }
  ];

  return {
    formatVersion: 1,
    passTypeIdentifier: passIdentity.passTypeIdentifier,
    serialNumber: passIdentity.serialNumber,
    teamIdentifier: configuration.teamIdentifier,
    organizationName: 'MexiCard',
    description: 'MexiCard',
    foregroundColor: 'rgb(248, 244, 235)',
    backgroundColor: 'rgb(0, 0, 0)',
    labelColor: 'rgb(233, 169, 98)',
    webServiceURL: configuration.webServiceURL,
    authenticationToken: passIdentity.authenticationToken,
    storeCard: {
      headerFields: [{ key: 'client', label: 'CLIENT', value: client.name || 'Mexi Cuts client' }],
      primaryFields,
      secondaryFields,
      auxiliaryFields,
      backFields
    },
    barcodes: [{
      format: 'PKBarcodeFormatQR',
      message: passIdentity.memberIdentifier,
      messageEncoding: 'iso-8859-1',
      altText: passIdentity.memberIdentifier
    }]
  };
}

module.exports = { buildStoreCardModel, formatDate, formatTime };
