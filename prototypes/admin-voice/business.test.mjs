import test from "node:test";
import assert from "node:assert/strict";
import { businessTurn } from "./personal/business.mjs";
import { moves, movePreview } from "./personal/moves.mjs";
import { createControls } from "./personal/controls.mjs";
import { clientDMs } from "./personal/client-dms.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const date = "2099-01-02";
const config = {
  dateOverrides: {
    [date]: {
      enabled: true,
      startTime: "09:00",
      endTime: "17:00",
      slotDuration: 30,
    },
  },
};
const rows = ["09:00 AM", "09:30 AM"].map((t, i) => ({
  id: "b" + i,
  timeSlot: date + " " + t,
  name: "Client " + i,
  status: "approved",
  price: 35,
  paymentStatus: i ? "paid" : "unpaid",
}));
const p = {
  kind: "move",
  target: "all",
  date,
  until: "",
  start: "",
  end: "",
  offset: "30",
};
test("batch moves permit vacated slots but refuse conflicts, past times and implied batches", () => {
  const change = moves(rows, [], config, p, "move all");
  assert.equal(change[0].to, rows[1].timeSlot);
  assert.throws(() => moves(rows, [], config, p, "move it"));
  assert.throws(() =>
    moves(rows, [], config, { ...p, offset: "-30" }, "move all"),
  );
  assert.throws(() =>
    moves(rows, [{ timeSlot: date + " 10:00 AM" }], config, p, "move all"),
  );
  assert.throws(() =>
    moves(
      rows,
      [],
      { ...config, blockedDates: { [date]: true } },
      p,
      "move all",
    ),
  );
  assert.throws(() =>
    moves(rows, [], config, { ...p, date: "2010-01-01" }, "move all"),
  );
});
test("transaction checks the entire batch again and updates slot mirrors only on approval", async () => {
  let data = rows;
  const db = {
    doc: (path) => ({
      path,
      get: async () => ({
        exists: false,
        data: () => (path === "settings/availability" ? config : undefined),
      }),
    }),
    collection: (name) => ({
      where() {
        return this;
      },
      get: async () => ({
        docs: (name === "bookings" ? data : []).map((row) => ({
          id: row.id,
          data: () => row,
        })),
      }),
    }),
  };
  const writes = [];
  db.runTransaction = (fn) =>
    fn({
      get: (r) => r.get(),
      set: (r) => writes.push(r.path),
      delete: (r) => writes.push(r.path),
      update: (r) => writes.push(r.path),
    });
  const proposal = await movePreview(db, p, "move all");
  data = rows.slice(0, 1);
  await assert.rejects(proposal.run());
  assert.equal(writes.length, 0);
  data = rows;
  await proposal.run();
  assert.equal(writes.filter((x) => x.startsWith("bookings/")).length, 2);
  assert.equal(writes.filter((x) => x.startsWith("bookedSlots/")).length, 3);
});
test("reports read fresh records even without thread history, exclude unpaid bookings from revenue", async () => {
  let count = 0;
  const args = {
    message: "monthly revenue",
    plan: async () => ({ ...p, kind: "revenue", target: "" }),
    snapshot: async () => ({ today: date, bookings: rows.slice(0, ++count) }),
  };
  assert.match((await businessTurn(args)).message, /\$0\.00/);
  assert.match((await businessTurn(args)).message, /\$35\.00/);
});
test("messaging never reaches the planner, Studio approval cannot be reused or used from Inbox", async () => {
  assert.match(
    (
      await businessTurn({
        message: "text my client",
        plan: () => assert.fail(),
      })
    ).message,
    /Inbox/,
  );
  const writes = [];
  const controls = createControls({
    api: async (...args) => writes.push(args),
  });
  const proposal = await businessTurn({
    message: "save idea fade",
    uid: "jarvis:1",
    controls,
    plan: async () => ({
      ...p,
      kind: "idea",
      target: "Fade",
      text: "Before and after",
      platforms: "",
    }),
  });
  assert.equal(writes.length, 0);
  await assert.rejects(controls.apply(proposal.actionId, "inbox:1"));
  await controls.apply(proposal.actionId, "jarvis:1");
  await assert.rejects(controls.apply(proposal.actionId, "jarvis:1"));
  assert.equal(writes.length, 1);
});
test("existing requests are available without old alerts. Typed wording is never a command", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "suite-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const sent = [],
    alerts = [];
  let text = "Hi, can I book a haircut?";
  const inbox = clientDMs({
    file: join(folder, "state"),
    native: { post: async (...args) => alerts.push(args) },
    invoke: async (req) => {
      if (req.op === "scanSocial")
        return JSON.stringify(
          req.platform === "TikTok" && req.section === "Requests"
            ? [{ key: "x", name: "Fixture", text }]
            : [],
        );
      sent.push(req);
      return req.acceptRequest ? "tiktok:accepted" : "submitted";
    },
  });
  await inbox.tick();
  const id = inbox.queue().items[0].id;
  assert.equal(alerts.length, 0);
  const body = "Send the booking link\nCancel";
  await inbox.manualReply(id, body).run();
  assert.equal(sent[0].body, undefined);
  assert.equal(sent[0].acceptRequest, true);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].section, "Primary");
  assert.equal(sent[1].afterAcceptance, true);
  assert.equal(sent[1].key, "x");
  assert.equal(sent[1].body, body);
  text = "Any haircut spots today?";
  await inbox.tick();
  await inbox.tick();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0][2], inbox.queue().items[0].id);
  assert.equal(inbox.manualReply(id, "oops").run, undefined);
});
test("weekly settings and caption defaults require review and reject stale data", async () => {
  const controls = createControls({});
  let stale = false;
  const writes = [];
  const doc = {
    ref: {},
    exists: true,
    updateTime: { isEqual: () => !stale },
    data: () => ({ businessHours: { Monday: { slotDuration: 45 } } }),
  };
  const db = {
    doc: () => ({ get: async () => doc }),
    runTransaction: (f) =>
      f({ get: async () => doc, update: (_, body) => writes.push(body) }),
  };
  const args = {
    uid: "owner",
    controls,
    db,
    message: "Set every Monday to 9 to 5",
    plan: async () => ({
      kind: "weeklyHours",
      target: "Monday",
      start: "09:00",
      end: "17:00",
    }),
  };
  const a = await businessTurn(args);
  assert.equal(writes.length, 0);
  stale = true;
  await assert.rejects(controls.apply(a.actionId, "owner"));
  assert.equal(writes.length, 0);
  const b = await businessTurn({
    ...args,
    message: "Use bold captions",
    plan: async () => ({ kind: "captionStyle", target: "bold" }),
    api: async (path, body) =>
      body
        ? writes.push(body)
        : { settings: { enabledIds: ["bold"] }, presets: [{ id: "bold" }] },
  });
  assert.equal(writes.length, 0);
  await controls.apply(b.actionId, "owner");
  assert.deepEqual(writes, [{ enabledIds: ["bold"], defaultId: "bold" }]);
});

test("TikTok acceptance keeps the original for manual review and never retries an uncertain send", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "suite-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  let primary = false;
  const attempts = [];
  const inbox = clientDMs({
    file: join(folder, "state"),
    native: { post: async () => {} },
    invoke: async (req) => {
      if (req.op === "scanSocial")
        return JSON.stringify(req.platform === "TikTok" &&
          req.section === (primary ? "Primary" : "Requests")
          ? [{ key: "abc", name: "Fixture", text: primary
              ? "Message request accepted. You can start chatting." : "Can I book?" }]
          : []);
      attempts.push(req);
      return attempts.length === 1 ? "Nothing sent." : "unavailable";
    },
  });
  await inbox.tick();
  const old = inbox.manualReply(inbox.queue().items[0].id, "old");
  primary = true;
  await inbox.tick();
  assert.match(await old.run(), /changed/);
  const item = inbox.queue().items[0];
  assert.equal(item.text, "Can I book?");
  assert.equal(item.request, false);
  await inbox.manualReply(item.id, "new").run();
  const next = inbox.queue().items[0];
  assert.notEqual(next.id, item.id);
  await inbox.manualReply(next.id, "new").run();
  await inbox.tick();
  assert.equal(attempts.length, 2);
  assert.ok(attempts.every((a) => a.afterAcceptance && !a.acceptRequest));
  assert.equal(inbox.queue().items.length, 0);
});
