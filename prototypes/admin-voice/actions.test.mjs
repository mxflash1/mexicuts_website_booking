import test from "node:test";
import assert from "node:assert/strict";
import { createActionService, appointmentDetails } from "./actions.mjs";
const future = Date.parse("2030-12-01T00:00:00Z"),
  date = "2030-12-03";
const base = {
  name: "Test Client",
  timeSlot: date + " 09:15 AM",
  status: "pending",
  paymentStatus: "unpaid",
  paymentMethod: "pending",
  service: "Fade",
  price: 20,
};
function fixture(extra = {}) {
  let clock = future;
  let records = {
      "settings/availability": {
        dateOverrides: {
          [date]: {
            enabled: true,
            startTime: "09:15",
            endTime: "12:00",
            slotDuration: 45,
          },
        },
      },
      "bookings/one": { ...base },
      ...extra,
    },
    lock = Promise.resolve();
  const snap = (path, source) => ({
    id: path.split("/").pop(),
    exists: !!source[path],
    data: () => structuredClone(source[path]),
  });
  const ref = (path) => ({
    path,
    id: path.split("/").pop(),
    update: async (value) => {
      records[path] = { ...records[path], ...value };
    },
  });
  const collection = (name) => {
    const query = {
      name,
      filters: [],
      where(k, op, v) {
        return { ...this, filters: [...this.filters, [k, op, v]] };
      },
      limit(n) {
        return { ...this, count: n };
      },
      doc(id) {
        return ref(name + "/" + id);
      },
    };
    return query;
  };
  const db = {
    collection,
    runTransaction(fn) {
      const execute = async () => {
        const draft = structuredClone(records);
        let writing = false;
        const tx = {
          async get(r) {
            assert.equal(writing, false, "all reads precede writes");
            if (r.path) return snap(r.path, draft);
            const docs = Object.keys(draft)
              .filter(
                (p) =>
                  p.startsWith(r.name + "/") &&
                  r.filters.every(([k, op, v]) =>
                    op === ">="
                      ? draft[p][k] >= v
                      : op === "<"
                        ? draft[p][k] < v
                        : op === "in"
                          ? v.includes(draft[p][k])
                          : draft[p][k] === v,
                  ),
              )
              .slice(0, r.count || Infinity)
              .map((p) => snap(p, draft));
            return { docs };
          },
          create(r, v) {
            writing = true;
            if (draft[r.path]) throw Error("already exists");
            draft[r.path] = v;
          },
          set(r, v) {
            writing = true;
            draft[r.path] = v;
          },
          update(r, v) {
            writing = true;
            draft[r.path] = { ...draft[r.path], ...v };
          },
        };
        const result = await fn(tx);
        records = draft;
        return result;
      };
      const result = lock.then(execute);
      lock = result.catch(() => {});
      return result;
    },
  };
  let synced = 0;
  const service = createActionService({
    db,
    serverTimestamp: () => 123,
    now: () => clock,
    syncCash: async () => {
      synced++;
    },
  });
  const plan = (kind) => ({
    kind,
    bookingIds: ["one"],
    bookings: [{ id: "one", ...records["bookings/one"] }],
  });
  return { service, db, plan, records: () => records, synced: () => synced, advance: ms => {clock+=ms;} };
}
test("approval writes atomically and repeated confirmation returns same receipt", async () => {
  const f = fixture();
  const p = f.service.propose(f.plan("accept"), "admin");
  const a = await f.service.apply(p.actionId, "admin");
  assert.equal(a.bookings[0].status, "approved");
  assert.equal(f.records()["bookings/one"].status, "approved");
  assert.ok(f.records()["bookedSlots/" + base.timeSlot.replace(/[\s:]/g, "_")]);
  const again = await f.service.apply(p.actionId, "admin");
  assert.equal(again.replayed, true);
});
test("cash confirmation saves method/status and syncs only once", async () => {
  const f = fixture({ "bookings/one": { ...base, status: "approved" } });
  const p = f.service.propose(f.plan("cash"), "admin");
  await Promise.all([
    f.service.apply(p.actionId, "admin"),
    f.service.apply(p.actionId, "admin"),
  ]);
  assert.equal(f.records()["bookings/one"].paymentMethod, "cash");
  assert.equal(f.records()["bookings/one"].paymentStatus, "paid");
  assert.equal(f.synced(), 1);
});
test("other admin cannot apply a proposal or read its receipt", async () => {
  const f = fixture();
  const p = f.service.propose(f.plan("accept"), "one");
  await assert.rejects(f.service.apply(p.actionId, "two"));
  await f.service.apply(p.actionId, "one");
  await assert.rejects(f.service.apply(p.actionId, "two"));
});
test("stale proposal makes no changes", async () => {
  const f = fixture();
  const p = f.service.propose(f.plan("accept"), "admin");
  await f.db.collection("bookings").doc("one").update({ price: 25 });
  await assert.rejects(f.service.apply(p.actionId, "admin"), /changed/);
  assert.equal(f.records()["bookings/one"].status, "pending");
});
test("closed hours and conflicting bookings reject approval", async () => {
  for (const extra of [
    {
      "settings/availability": {
        dateOverrides: { [date]: { enabled: false } },
      },
    },
    { "bookings/two": { ...base, status: "approved" } },
  ]) {
    const f = fixture(extra);
    const p = f.service.propose(f.plan("accept"), "admin");
    await assert.rejects(f.service.apply(p.actionId, "admin"), /conflicts/);
    assert.equal(f.records()["bookings/one"].status, "pending");
  }
});
test("manual booking creates one booking and slot even on repeated requests", async () => {
  const f = fixture();
  const p = f.service.propose(
    {
      kind: "create",
      appointment: {
        name: "New Client",
        phone: "0400000000",
        date,
        time: "10:00 AM",
        service: "Fade",
        price: 20,
      },
      bookingIds: [],
    },
    "admin",
  );
  const a = await f.service.apply(p.actionId, "admin");
  await f.service.apply(p.actionId, "admin");
  assert.equal(a.bookings.length, 1);
  assert.equal(
    Object.keys(f.records()).filter((k) => k.startsWith("bookings/voice-"))
      .length,
    1,
  );
  assert.equal(a.bookings[0].phone, "61400000000");
});
test("two competing creates cannot double-book a slot", async () => {
  const f = fixture();
  const plan = {
    kind: "create",
    appointment: {
      name: "New Client",
      phone: "0400000000",
      date,
      time: "10:00 AM",
      service: "Fade",
      price: 20,
    },
    bookingIds: [],
  };
  const p = f.service.propose(plan, "admin"),
    q = f.service.propose(plan, "admin");
  const results = await Promise.allSettled([
    f.service.apply(p.actionId, "admin"),
    f.service.apply(q.actionId, "admin"),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
});
test("expired confirmation and invalid phone/service are rejected", async () => {
  const f = fixture();
  const p = f.service.propose(f.plan('accept'), 'admin');
  f.advance(300001);
  await assert.rejects(f.service.apply(p.actionId,'admin'),/expired/);
  for (const a of [
    { phone: "123", service: "Fade" },
    { phone: "0400000000", service: "Other" },
  ])
    assert.throws(() =>
      appointmentDetails({
        name: "Test Client",
        date,
        time: "10:00 AM",
        price: 20,
        ...a,
      }),
    );
});

test('saved receipt survives an action-service restart',async()=>{const f=fixture();const p=f.service.propose(f.plan('accept'),'admin');await f.service.apply(p.actionId,'admin');const restarted=createActionService({db:f.db,serverTimestamp:()=>123,now:()=>future});assert.equal((await restarted.apply(p.actionId,'admin')).replayed,true);});
test('failed sheet sync keeps payment saved and repeats warning without another call',async()=>{const f=fixture({'bookings/one':{...base,status:'approved'}});let calls=0;const service=createActionService({db:f.db,serverTimestamp:()=>123,now:()=>future,syncCash:async()=>{calls++;throw Error('offline')}});const p=service.propose(f.plan('cash'),'admin');const first=await service.apply(p.actionId,'admin');assert.match(first.warning,/sheet/);assert.equal(f.records()['bookings/one'].paymentStatus,'paid');assert.match((await service.apply(p.actionId,'admin')).warning,/sheet/);assert.equal(calls,1);});
