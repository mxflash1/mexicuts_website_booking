// Admin attendance actions.
(function (global) {
  'use strict';
  const pendingAttendance = new Set();
  async function toggleNoShow(id, button) {
    if(pendingAttendance.has(id))return;
    pendingAttendance.add(id);
    try {
      return await global.runPayment(id, 'Updating attendance…', async()=>{
        const snapshot=await global.db.collection('bookings').doc(id).get();
        if(!snapshot.exists)throw Error('Booking no longer exists. Refresh payments.');
        const record=snapshot.data(),undo=record.attendanceStatus==='no-show';
        if(!await global.customConfirm(undo?'Undo no-show?':'Mark no-show?',`${record.name||'This customer'} · ${record.timeSlot||''}. ${undo?'This restores the appointment to outstanding payments if unpaid.':'This records their absence and removes the appointment from outstanding payments. The booking is kept; no payment is recorded.'}`))return;
        const changes=undo?{attendanceStatus:record.attendanceBeforeNoShow??null}:{attendanceStatus:'no-show',attendanceBeforeNoShow:record.attendanceStatus??null};
        await global.db.collection('bookings').doc(id).update(changes);
        global.AdminActions.invalidate('payments');
        if(undo) global.updatePaymentRow(id,changes);
        else global.removePaymentRow(id);
        global.AdminActions.notify(undo?'No-show undone.':'No-show recorded. Removed from outstanding payments.');
        await global.loadUnmatchedSheetRows();
      });
    }catch(error){global.AdminActions.notify(error.message||'Could not record attendance. Try again.',true);}
    finally{pendingAttendance.delete(id);}
  }
  global.AdminPresentation = {toggleNoShow};
})(window);
