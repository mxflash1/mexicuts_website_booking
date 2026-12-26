'use strict';
function database(initial) {
  const data = new Map(Object.entries(initial));
  const ref = path => ({ path, id: path.split('/').pop(),
    get: async () => snap(path), update: async value => data.set(path, { ...data.get(path), ...value }) });
  const snap = path => ({ exists: data.has(path), id: path.split('/').pop(), ref: ref(path), data: () => data.get(path) });
  const db = { collection(name) {
    const filters = []; let max = Infinity;
    const query = { doc: id => ref(`${name}/${id}`), where: (key, op, value) => { filters.push([key, value]); return query; },
      limit: value => { max = value; return query; }, async get() {
        const docs = [...data.keys()].filter(path => path.startsWith(`${name}/`) && filters.every(([key, value]) => data.get(path)[key] === value)).slice(0, max).map(snap);
        return { docs, size: docs.length, empty: !docs.length };
      } };
    return query;
  }, async runTransaction(fn) {
    return fn({ get: ref => ref.get(), set: (ref, value) => data.set(ref.path, value),
      update: (ref, value) => ref.update(value), delete: ref => data.delete(ref.path) });
  } };
  return { db, data };
}
const admin = { firestore: { FieldValue: { serverTimestamp: () => 'timestamp' } } };
const initial = {
  'settings/wallet': { enabled: true },
  'walletEnrollments/c1': { enabled: true },
  'walletPasses/c1': { clientId: 'c1', passTypeIdentifier: 'pass.test', updateTag: 2, serialNumber: 's1' },
  'walletRegistrations/r1': { clientId: 'c1', deviceLibraryIdentifier: 'd1', passTypeIdentifier: 'pass.test' },
  'walletDevices/d1': { pushToken: 'token' }
};

module.exports = { database, admin, initial };
