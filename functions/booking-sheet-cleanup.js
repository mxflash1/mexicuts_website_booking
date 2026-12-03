'use strict';
const normalize = value => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
function paymentDate(booking) {
  const date = String(booking.timeSlot || '').match(/^(\d{4})-(\d{2})-(\d{2}) /);
  if (!date) return null;
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  return months[Number(date[2])-1] ? `${Number(date[3])} ${months[Number(date[2])-1]} ${date[1]}` : null;
}
function selectRows(rows, bookingId, booking, otherBookings, payment) {
  const exact = rows.flatMap((row, i) => row[5] === bookingId ? [i] : []);
  if (exact.length || !payment) return {indexes:exact};
  const date = paymentDate(booking);
  if (!date || !normalize(booking.name)) return {indexes:[], review:true};
  const matches = rows.flatMap((row,i) => !row[5] && normalize(row[0]) === normalize(date) && normalize(row[2]) === normalize(booking.name) ? [i] : []);
  if (!matches.length) return {indexes:[]};
  const competing = otherBookings.some(b => normalize(b.name) === normalize(booking.name) && paymentDate(b) === date);
  return matches.length === 1 && !competing ? {indexes:matches} : {indexes:[],review:true};
}
async function cleanupSheet({sheets, spreadsheetId, bookingId, booking, otherBookings=[], payment=false, identityResolved=false, rememberIdentity=async()=>{}}) {
  const meta = await sheets.spreadsheets.get({spreadsheetId,fields:'sheets.properties'});
  const properties = meta.data.sheets[0].properties;
  const range = `'${properties.title.replace(/'/g,"''")}'!A:F`;
  const response = await sheets.spreadsheets.values.get({spreadsheetId,range});
  const result = selectRows(response.data.values || [],bookingId,booking,otherBookings,payment && !identityResolved);
  if (result.review) throw new Error('Ambiguous legacy payment row: manual reconciliation required for booking '+bookingId);
  if (payment && result.indexes.length) {
    // Tag legacy rows before removal; persist resolution before deleting so a
    // retry cannot fall back to a different same-name/day legacy row.
    for (const index of result.indexes) {
      await sheets.spreadsheets.values.update({spreadsheetId,
        range: `'${properties.title.replace(/'/g,"''")}'!F${index+1}`,
        valueInputOption:'RAW', resource:{values:[[bookingId]]}});
    }
    await rememberIdentity();
  }
  if (result.indexes.length) await sheets.spreadsheets.batchUpdate({spreadsheetId,resource:{requests:result.indexes.sort((a,b)=>b-a).map(i=>({deleteDimension:{range:{sheetId:properties.sheetId,dimension:'ROWS',startIndex:i,endIndex:i+1}}}))}});
  return result.indexes.length;
}
module.exports={selectRows,cleanupSheet};
