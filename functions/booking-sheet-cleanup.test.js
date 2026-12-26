const test=require('node:test');const assert=require('node:assert/strict');const {selectRows,cleanupSheet}=require('./booking-sheet-cleanup');
const booking={name:'Test Client',timeSlot:'2026-12-03 12:00 PM'};
test('IDs remove all duplicate copies without touching another booking',()=>{
 assert.deepEqual(selectRows([['','','','','','b1'],['','','','','','b2'],['','','','','','b1']],'b1',booking,[],true),{indexes:[0,2]});
});
test('legacy payment matching requires unique name/day and no competing booking',()=>{
 const rows=[['3 December 2026','','Test Client',20,'']];
 assert.deepEqual(selectRows(rows,'b1',booking,[],true),{indexes:[0]});
 assert.equal(selectRows([...rows,...rows],'b1',booking,[],true).review,true);
 assert.equal(selectRows(rows,'b1',booking,[booking],true).review,true);
 assert.deepEqual(selectRows(rows,'b1',booking,[],false),{indexes:[]});
 assert.deepEqual(selectRows([],'b1',booking,[],true),{indexes:[]});
});
test('cleanup uses actual tab ID, deletes bottom up and propagates API errors for retry',async()=>{
 let requests;const sheets={spreadsheets:{get:async()=>({data:{sheets:[{properties:{sheetId:42,title:'Payments'}}]}}),values:{get:async()=>({data:{values:[['','','','','','b1'],['','','','','','b1']]}})},batchUpdate:async arg=>{requests=arg.resource.requests;}}};
 await cleanupSheet({sheets,spreadsheetId:'sheet',bookingId:'b1',booking});assert.equal(requests[0].deleteDimension.range.sheetId,42);assert.equal(requests[0].deleteDimension.range.startIndex,1);
 sheets.spreadsheets.batchUpdate=async()=>{throw Error('Unavailable');};await assert.rejects(cleanupSheet({sheets,spreadsheetId:'sheet',bookingId:'b1',booking}),/Unavailable/);
});
test('legacy identity is saved before deletion and retry never selects another legacy row',async()=>{
 const events=[];let rows=[['3 December 2026','','Test Client',20,'']];
 const sheets={spreadsheets:{get:async()=>({data:{sheets:[{properties:{sheetId:7,title:'Payments'}}]}}),values:{get:async()=>({data:{values:rows}}),update:async()=>{events.push('tag');rows[0][5]='b1';}},batchUpdate:async()=>{events.push('delete');rows=[];}}};
 await cleanupSheet({sheets,spreadsheetId:'sheet',bookingId:'b1',booking,payment:true,rememberIdentity:async()=>events.push('remember')});
 assert.deepEqual(events,['tag','remember','delete']);
 rows=[['3 December 2026','','Test Client',20,'']];
 assert.equal(await cleanupSheet({sheets,spreadsheetId:'sheet',bookingId:'b1',booking,payment:true,identityResolved:true}),0);
 assert.equal(events.length,3);
});
