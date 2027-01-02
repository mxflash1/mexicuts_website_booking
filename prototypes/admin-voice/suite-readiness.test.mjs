import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clientDMs, priority } from "./personal/client-dms.mjs";
import { checkHealth } from "./personal/suite-watch.mjs";
import { createControls } from "./personal/controls.mjs";
import {
  bookingAction,
  unsettled,
  sheetRow,
} from "./personal/booking-actions.mjs";
import { studioAction, rankReels } from "./personal/studio-actions.mjs";
import { shopSettings } from "./personal/shop-settings.mjs";
import { threads } from "./personal/service.mjs";
import { businessTurn } from "./personal/business.mjs";

test("360 enquiry combinations plus personal, spam and closed enquiries", () => {
  for (const greeting of ["Hey mate, ", "Yo bro ", "Hi. ", ""])
    for (const ask of [
      "Are you open for a",
      "U free for a",
      "can I get a",
      "are ya availble for a",
      "keen for a",
      "could I book a",
      "Cud I get a",
      "looking for a",
      "do you do a",
      "how much for a",
    ])
      for (const cut of [
        "buzz cut",
        "buzzcut",
        "buz cut",
        "haricut",
        "fade",
        "low taper",
        "crew cut",
        "trim",
        "haircut",
      ]) {
        const q = greeting + ask + " " + cut + " tmrw? Thanks";
        assert.equal(priority(q), "alert", q);
      }
  for (const msg of [
    "Can I borrow a car?",
    "Are u free for dinner?",
    "Are you open for gym?",
    "Love your haircut",
    "How much was the price cut?",
    "Are you free for football training?",
    "Just got a haircut, all sorted",
    "I need a cut of the profits",
    "Can you book a hotel?",
    "I’m outside",
    "what time is practice",
    "can you do a video cut?",
    "Marketing services for barbers",
    "Can you make the final cut?",
    "Thanks for the haircut",
    "no need to reply, can I get a haircut?",
  ])
    assert.equal(priority(msg), null, msg);
});
test("monitor waits, deduplicates, clears recovered channels and retries undelivered alerts", async () => {
  const alerts = [];
  const notify = async (text) => {
    alerts.push(text);
    return alerts.length > 1;
  };
  let s = await checkHealth({}, ["iMessage"], notify, 1);
  for (const t of [60000, 120001, 180001, 240000])
    s = await checkHealth(s, ["iMessage"], notify, t);
  assert.equal(alerts.length, 2);
  assert.deepEqual(await checkHealth(s, [], notify, 250000), {});
});
test("observed history survives a restart, repeated unread preview gets one new review", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mx-read-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const row = {
    key: "id",
    name: "Client",
    text: "hey",
    unread: false,
    time: "now",
  };
  let alerts = 0;
  const create = () =>
    clientDMs({
      file: path.join(dir, "state"),
      native: {
        post: async () => {
          alerts++;
          return true;
        },
      },
      invoke: async (r) =>
        r.op === "scanSocial"
          ? JSON.stringify(
              r.platform === "Instagram" && r.section === "Primary"
                ? [row]
                : [],
            )
          : "Submitted. Delivery unverified.",
    });
  let w = create();
  await w.tick();
  row.text = "Any availability?";
  row.unread = true;
  await w.tick();
  await w.manualReply(w.queue().items[0].id, "Friday?").run();
  await w.tick();
  assert.equal(w.queue().archive.length, 1);
  row.unread = false;
  await w.tick();
  w = create();
  row.unread = true;
  await w.tick();
  await w.tick();
  assert.equal(alerts, 2);
  assert.deepEqual(
    w.queue().items[0].history.map((x) => x.text),
    ["Any availability?", "Friday?"],
  );
});
test("SMS history stays with one peer and carries provider status", () => {
  const num = "+61400000000",
    client = "+61400000001";
  const old = {
    from: num,
    to: client,
    direction: "outbound-api",
    date_created: "2026-01-01",
    status: "delivered",
    body: "ok",
    sid: "1",
  };
  const recent = {
    from: client,
    to: num,
    direction: "inbound",
    date_created: "2026-01-02",
    body: "Can I book?",
    sid: "2",
  };
  const rows = threads(
    [recent, old, { ...old, to: "+61444444444", body: "different" }],
    num,
  );
  assert.equal(rows[0].history.length, 1);
  assert.equal(rows[0].history[0].status, "delivered");
});
function fake() {
  let writes = [],
    version = 0;
  const b = {
    name: "Fixture Client",
    phone: "+61400000000",
    timeSlot: "2026-01-01 01:00 PM",
    price: 35,
    status: "approved",
    paymentStatus: "pending",
  };
  const u = { name: b.name, phone: "0400000000", accountStatus: "approved" };
  function doc(id, x) {
    const n = version;
    return {
      id,
      exists: true,
      ref: { id },
      data: () => x,
      updateTime: { n, isEqual: (other) => other.n === n },
    };
  }
  const list = (key, field) =>
    key === "users" ? [doc("u", u)] : field === "userId" ? [] : [doc("b", b)];
  function collection(key, field) {
    return {
      where: (f) => collection(key, f),
      select() {
        return this;
      },
      async get() {
        const docs = list(key, field);
        return { docs, size: docs.length };
      },
    };
  }
  const tx = {
    get: async (q) => (q.get ? q.get() : doc(q.id, q.id === "u" ? u : b)),
    update: (ref, x) => writes.push([ref.id, x]),
    delete: (ref) => writes.push([ref.id, "delete"]),
  };
  return {
    db: { collection, runTransaction: (fn) => fn(tx) },
    writes,
    b,
    u,
    change: () => version++,
  };
}
const plan = {
  target: "Fixture Client",
  date: "2026-01-01",
  start: "13:00",
  text: "card",
};
test("Admin payment method and receipt require matching records and a sheet preflight", async () => {
  for (const kind of ["paymentMethod", "recordPayment"]) {
    const { db, writes, b } = fake();
    let synced = 0;
    const action = await bookingAction(
      db,
      { ...plan, kind },
      async () => async () => synced++,
    );
    assert.equal(writes.length, 0);
    await action.run();
    assert.equal(synced, 1);
    assert.equal(writes[0][1].paymentMethod, "card");
    assert.equal(
      writes[0][1].paymentStatus,
      kind === "recordPayment" ? "paid" : undefined,
    );
    const row = ["1 January 2026", "", b.name];
    assert.equal(sheetRow([row], b), 1);
    assert.throws(() => sheetRow([row, row], b));
    const refuse = await bookingAction(db, { ...plan, kind }, async () => {
      throw Error();
    });
    await refuse.run();
    assert.equal(writes.length, 1);
  }
});
test("no-show, undo, note, cancellation and guest actions recheck the exact booking", async () => {
  for (const kind of [
    "noShow",
    "undoNoShow",
    "cancelBooking",
    "linkGuests",
    "bookingNote",
    "approveClient",
  ]) {
    const { db, writes, b, u, change } = fake();
    const p = { ...plan, kind };
    if (kind === "cancelBooking") {
      p.date = "2099-01-01";
      b.timeSlot = p.date + " 01:00 PM";
    }
    if (kind === "undoNoShow") b.attendanceStatus = "no-show";
    if (kind === "approveClient") u.accountStatus = "pending";
    const make = () =>
      ["bookingNote", "approveClient"].includes(kind)
        ? shopSettings(db, p)
        : bookingAction(db, p);
    const stale = await make();
    change();
    await assert.rejects(stale.run());
    assert.equal(writes.length, 0);
    await (await make()).run();
    assert.equal(writes.length, kind === "linkGuests" ? 2 : 1);
    if (kind === "linkGuests") {
      assert.equal(writes[0][1].userId, "u");
      b.userId = "other";
      await assert.rejects(make());
    }
    if (kind === "bookingNote") assert.equal(writes[0][1].notes, "card");
    if (kind === "cancelBooking") assert.equal(writes[0][1], "delete");
  }
});
test("Admin excludes future visits, no-shows and settled bookings but flags missing methods", async () => {
  const { b } = fake();
  const rows = [
    b,
    { ...b, timeSlot: "2099-01-01 09:30 AM" },
    { ...b, attendanceStatus: "no-show" },
    { ...b, paymentStatus: "paid", paymentMethod: "card" },
    { ...b, paymentStatus: "paid", paymentMethod: "pending" },
  ];
  assert.deepEqual(
    rows.map((x) => unsettled(x)),
    [true, false, false, false, true],
  );
  const report = await businessTurn({
    message: "outstanding payments",
    plan: async () => ({ kind: "outstanding" }),
    snapshot: async () => ({ today: "2027-01-01", bookings: rows }),
  });
  assert.match(report.message, /2 bookings.*70\.00/);
});
test("device and context changes cannot transfer, extend or replay an approval", async (t) => {
  let writes = 0;
  const c = createControls({}),
    make = () =>
      c.preview({ message: "test", run: async () => ++writes }, "owner")
        .actionId;
  const id = make();
  await assert.rejects(c.apply(id, "other"));
  await assert.rejects(createControls({}).apply(id, "owner"));
  await c.apply(id, "owner");
  await assert.rejects(c.apply(id, "owner"));
  const expired = make();
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 300001);
  await assert.rejects(c.apply(expired, "owner"));
  assert.equal(writes, 1);
});
const job = {
  id: "phone-0000000000000001",
  title: "Fixture",
  clips: [{ id: "x", stage: "other", originalName: "a.mp4", note: "note" }],
  status: "collecting",
};
test("Studio workflows bind the displayed template, clip, Story, series and weekly version", async () => {
  const logs = [];
  const draft = {
    slot: "2099-02-01",
    title: "Fixture",
    id: "one",
    token: "a",
    state: "review",
    version: 1,
  };
  const story = {
    ...job,
    revision: 1,
    hash: "abc",
    category: "Fade",
    status: "review",
  };
  const group = {
    batch: "2099-02-01",
    digest: "abc",
    episodes: [{ at: "2099-02-01", id: job.id, caption: "a" }],
  };
  const get = {
    jobs: [job],
    library: { references: [], inspiration: [{ title: job.title, id: "ref" }] },
    series: [group],
    "stories?includeArchived=1": [story],
    ["stories/" + job.id]: story,
    soundtracks: {
      tracks: [{ id: "audio-" + "a".repeat(64), title: "Track" }],
    },
  };
  const api = async (route, body) =>
    body ? logs.push({ route, body }) : route==="jobs/"+job.id
      ? {...job, clips:logs.findLast(x=>x.route===route+"/labels")?.body.clips||job.clips}
      : get[route];
  const reels = async (x) =>
    x.action === "list"
      ? { drafts: [draft] }
      : x.action === "managed"
        ? { managed: false }
        : logs.push(x);
  for (const [kind, text, target] of [
    ["useTemplate", "New"],
    ["labelClip", "exclude"],
    ["storyAudio", "muted"],
    ["storyApprove"],
    ["approveSeries", "", group.batch],
    ["weeklyChange", "Shorten"],
    ["editTrack", "Track"],
    ["submitEdit"],
  ]) {
    const n = logs.length;
    const a = await studioAction(
      { kind, target: target || "Fixture", text, offset: "1" },
      api,
      { reels },
    );
    assert.equal(logs.length, n);
    await a.run();
    assert.equal(logs.length, n + 1);
  }
  assert.equal(logs[0].body.referenceId, "ref");
  assert.equal(logs[1].body.clips[0].note, "note");
  const action = await studioAction(
    { kind: "storyReject", target: "Fixture" },
    api,
    { reels },
  );
  story.revision++;
  await assert.rejects(action.run());
});
test("rank actual interactions, preserve unknown metrics, never save an idea for a changed rank", async () => {
  const rows = [
    [
      "20270101",
      "A",
      "https://www.instagram.com/reel/first/",
      "12",
      null,
      null,
      "1",
      "140",
    ],
    [
      "20270102",
      "B",
      "https://www.instagram.com/reel/second/",
      "42",
      "1000",
      "4",
      "1",
      "200",
    ],
  ];
  assert.equal(rankReels(rows)[0].title, "B");
  assert.equal(rankReels(rows)[1].saves, null);
  const writes = [];
  const act = await studioAction(
    { kind: "similarIdea", target: "#1" },
    async (...args) => writes.push(args),
    { analytics: async () => rows },
  );
  await act.run();
  assert.equal(writes[0][0], "ideas");
  rows[0][3] = "70";
  await assert.rejects(act.run());
  assert.equal(writes.length, 1);
});
test("schedule and reschedule touch only the fixture with fresh review, time and channel", async () => {
  const item = {
    ...job,
    status: "approved",
    review: { approved: true, version: 1, sha256: "hash" },
    approval: { version: 1, sha256: "hash" },
  };
  const writes = [];
  const c = createControls({
    api: async (route, body) => (body ? writes.push({ route, body }) : [item]),
  });
  const p = {
    kind: "schedule",
    target: item.title,
    text: "",
    platforms: "instagram",
    date: "2099-01-01",
    start: "12:00",
    end: "",
  };
  const first = await c.planSuite(p, "schedule Fixture on Instagram");
  await first.run();
  assert.deepEqual(writes[0].body.platforms, ["instagram"]);
  item.status = "publish_requested";
  item.receipt = { status: "scheduled" };
  item.scheduledFor = "2099-01-01T12:00";
  const second = await c.planSuite(
    { ...p, kind: "reschedule", start: "14:00" },
    "reschedule Fixture",
  );
  await second.run();
  assert.equal(writes[1].body.scheduleAt, "2099-01-01T14:00");
  item.scheduledFor = "2099-01-02T11:00";
  await assert.rejects(second.run());
  assert.equal(writes.length, 2);
});

test("morning alert is claimed once even after concurrent checks and restart", async (t) => {
  const { personal } = await import("./personal/service.mjs");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mx-morning-"));
  t.after(() => fs.rmSync(folder, { recursive: true }));
  const when = new Date("2027-01-02T22:01:00Z");
  let alerts = 0;
  const opts = {
    folder,
    phone: "+61400000000",
    manualOnly: true,
    native: {
      post: async () => {
        alerts++;
        return true;
      },
    },
    provider: async () => ({ inbox: async () => [] }),
    snapshot: async () => ({
      today: "2027-01-03",
      bookings: [],
      availability: { businessHours: {} },
    }),
  };
  const worker = await personal(opts);
  await Promise.all([worker.tick(when), worker.tick(when)]);
  await (await personal(opts)).tick(when);
  assert.equal(alerts, 1);
  const record = JSON.parse(fs.readFileSync(path.join(folder, "state.json")))
    .briefChecks["2027-01-03"];
  assert.equal(record.attempts, 1);
  assert.ok(record.apnsAccepted);
});

test("contact, price, signup and pending edits affect only explicitly selected fields", async () => {
  for (const [kind, expected] of [
    ["editClient", { name: "New Name" }],
    ["rejectClient", { accountStatus: "rejected" }],
    ["bookingPrice", { price: 30 }],
    ["editBookingContact", { name: "New Name" }],
    ["rejectBooking", { status: "rejected" }],
  ]) {
    const { b, u, db, writes } = fake();
    b.status = "pending";
    u.accountStatus = "pending";
    const a = await bookingAction(db, {
      ...plan,
      kind,
      text: "New Name",
      price: "30",
    });
    assert.equal(writes.length, 0);
    await a.run();
    assert.deepEqual(writes[0][1], expected);
  }
});
test("block an interval only after reviewing and refuse a concurrent settings edit", async () => {
  let revision = 1,
    fields;
  const ref = {
    get: async () => {
      const n = revision;
      return { data: () => ({}), updateTime: { n, isEqual: (v) => v.n === n } };
    },
  };
  const c = createControls({
    db: {
      doc: () => ref,
      runTransaction: (fn) =>
        fn({ get: () => ref.get(), update: (_, x) => (fields = x) }),
    },
  });
  const p = {
    kind: "block",
    date: "2099-01-01",
    start: "12:00",
    end: "12:30",
    target: "",
    text: "",
    platforms: "",
  };
  const a = await c.planSuite(p, "block");
  revision++;
  await assert.rejects(a.run());
  assert.equal(fields, undefined);
  await (await c.planSuite(p, "block")).run();
  assert.equal(fields.blockedTimes[p.date][0].endTime, "12:30");
});
test("Studio plan and idea switches write only on confirmation, Story publishing requires an explicit request", async () => {
  const idea = {
    id: "1",
    title: "Fixture",
    updatedAt: "today",
    context: "example",
  };
  const writes = [];
  const api = async (route, body) =>
    body ? writes.push(route) : route === "ideas" ? [idea] : { haircuts: [] };
  for (const kind of ["dailyIdea", "dailyEdit", "haircutPlan"]) {
    const n = writes.length;
    const a = await studioAction(
      { kind, text: "on", target: "Fixture", date: "2026-01-01" },
      api,
    );
    assert.equal(writes.length, n);
    await a.run();
  }
  assert.deepEqual(writes, ["ideas", "daily/create", "schedule/haircuts"]);
  const answer = await businessTurn({
    message: "Check this Story",
    plan: async () => ({ kind: "storyPublish" }),
    api,
  });
  assert.equal(answer.actionId, undefined);
  assert.match(answer.message, /publish Story now/);
});
