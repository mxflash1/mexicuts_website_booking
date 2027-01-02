import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { nativeAlerts } from "./personal/notify.mjs";
import { clientDMs, priority } from "./personal/client-dms.mjs";
import { suiteSnapshot, needsReply } from "./personal/suite.mjs";
function dir(t) {
  const d = mkdtempSync(join(tmpdir(), "suite-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}
test("Studio push uses its own APNs topic even after a separate Jarvis launch", async (t) => {
  const root = dir(t),
    sent = [];
  const native = nativeAlerts(root, async (...args) => {
    sent.push(args);
    return 200;
  });
  const register = (kind, suite) =>
    native.register({
      kind,
      suite,
      social: true,
      token: (suite ? "aa" : "bb").repeat(32),
    });
  register("alert", false);
  await native.post("alert", "one");
  register("alert", true);
  register("voip", true);
  register("alert", false);
  await native.post("alert", "New MexiCuts text. How would you like to reply?");
  await native.post("voip", undefined, "ticket");
  assert.equal(sent[0][3], "au.mexicuts.jarvis");
  assert.equal(sent[1][3], "au.mexicuts.companion");
  assert.equal(sent[1][2].suiteInbox, true);
  assert.equal(sent[2][2].socialId, "ticket");
  assert.equal(sent[2][3], "au.mexicuts.companion");
  assert.equal(sent[2][2].aps.alert, undefined);
  assert.equal(sent[1][0], "aa".repeat(32));
});
test("filter personal chatter, opt-outs, simple thanks and flag time-sensitive business", () => {
  for (const text of [
    "You: Can I book in?",
    "Can you fit me in for football?",
    "Do you have availability at the gym?",
    "How do I book a flight?",
    "Thanks for the haircut",
    "Already booked a haircut",
  ])
    assert.equal(priority(text), null, text);
  assert.equal(
    priority("How do I book an appointment? The link isn’t in your bio."),
    "alert",
  );
  assert.equal(priority("Any spots today?"), "alert");
  assert.equal(priority("I'm outside for my haircut"), "call");
  assert.equal(priority("Can you fit me in ASAP? No rush"), "alert");
  for (const body of [
    "thanks mate",
    "football practice today?",
    "Your verification code is 1234",
  ])
    assert.equal(needsReply({ body }, null), false);
  assert.equal(
    needsReply({ body: "What’s your next slot?", blocked: true }, null),
    false,
  );
});
test("iMessage shows only new work, suppresses private data, previews replies and expires stale tickets", async (t) => {
  const file = join(dir(t), "queue"),
    events = [],
    posts = [];
  let row = {
    name: "+61400000000",
    key: "+61400000000",
    messageId: "a",
    time: "recent",
    text: "Any availability today?",
    created: Date.now(),
  };
  const worker = clientDMs({
    file,
    messages: true,
    native: {
      post: async (...args) => {
        posts.push(args);
        return true;
      },
    },
    invoke: async (req) => {
      if (req.op === "scanSocial")
        return JSON.stringify(req.platform === "iMessage" ? [row] : []);
      events.push(req);
      return "submitted";
    },
  });
  await worker.tick();
  assert.equal(posts.length, 0);
  row = { ...row, messageId: "b", text: "See you at the beach tonight" };
  await worker.tick();
  assert.equal(readFileSync(file, "utf8").includes("beach"), false);
  row = { ...row, messageId: "c", text: "How do I book an appointment?" };
  await worker.tick();
  await worker.tick();
  assert.equal(posts.length, 1);
  assert.ok(!JSON.stringify(posts).includes("appointment"));
  const shown = worker.queue().items[0];
  assert.ok(!shown.key && !shown.messageId);
  const plan = worker.plan("send them the booking link", shown.id);
  assert.match(plan.message, /mexicuts.au/);
  assert.equal(events.length, 0);
  row = { ...row, messageId: "d", outgoing: true, text: " " };
  await worker.tick();
  await plan.run();
  assert.equal(events.length, 0);
  assert.equal(worker.queue().items.length, 0);
  row = {
    ...row,
    messageId: "e",
    outgoing: false,
    text: "How much is a haircut?",
  };
  await worker.tick();
  const id = worker.queue().items[0].id;
  const once = worker.plan("Reply: Hello", id);
  await once.run();
  await once.run();
  assert.equal(events.length, 1);
  assert.equal(events[0].messageId, "e");
});
test("private suite inbox combines available work and reports outages without false zeroes", async () => {
  const phone = "+61410000000";
  const state = await suiteSnapshot({
    clientInbox: { queue: () => ({ items: [], offline: ["iMessage"] }) },
    assistant: {
      handle: async () => [
        {
          id: "a",
          from: phone,
          body: "I’m running late",
          date: "2027-01-01T00:00Z",
        },
        { id: "b", from: phone, body: "Cheers mate" },
      ],
    },
    snapshot: async () => ({
      today: "2027-01-01",
      bookings: [
        {
          phone,
          name: "Fixture",
          timeSlot: "2027-01-01 10:15 AM",
          status: "approved",
        },
      ],
    }),
    now: new Date("2027-01-01T00:00Z"),
  });
  assert.equal(state.items.length, 1);
  assert.match(state.items[0].name, /Fixture/);
  assert.equal(state.items[0].level, "call");
  assert.deepEqual(state.offline, ["iMessage"]);
});

test("appointment context can escalate a short direct message and stale approvals cannot retry a refused send", async (t) => {
  let rows = [],
    sends = 0;
  const worker = clientDMs({
    file: join(dir(t), "queue"),
    messages: true,
    urgentClient: async (item) => item.from === "+61400000000",
    native: { post: async () => true },
    invoke: async (req) => {
      if (req.op === "scanSocial")
        return JSON.stringify(req.platform === "iMessage" ? rows : []);
      sends++;
      return "Conversation changed. Nothing sent.";
    },
  });
  await worker.tick();
  rows = [
    {
      name: "Fixture",
      key: "+61400000000",
      messageId: "z",
      time: "recent",
      text: "I'm outside",
      created: Date.now(),
    },
  ];
  await worker.tick();
  const item = worker.queue().items[0];
  assert.equal(item.level, "call");
  const first = worker.plan("Reply: Hi", item.id),
    second = worker.plan("Reply: Hey", item.id);
  await first.run();
  await second.run();
  assert.equal(sends, 1);
  const next = worker.queue().items[0];
  assert.notEqual(next.id, item.id);
  worker.dismiss(next.id);
  assert.deepEqual(worker.queue().items, []);
});
test("SMS call reviews only the triggering message and confirms one reply", async () => {
  const { smsCallPlan } = await import("./personal/suite.mjs");
  const { createControls } = await import("./personal/controls.mjs");
  const id = "SM" + "a".repeat(32),
    sent = [];
  const rows = [
    { id: "other", body: "unrelated" },
    { id, from: "+61411111111", body: "I'm outside" },
  ];
  const deps = {
    assistant: {
      handle: async (op, data) => {
        if (op === "suite-texts") return rows;
        sent.push(data);
        return { ok: true, status: "queued" };
      },
    },
    snapshot: async () => ({
      bookings: [{ name: "Alex", phone: "0411111111" }],
    }),
  };
  const intro = await smsCallPlan(deps, id, "Review client DM");
  assert.match(intro.message, /Alex.*outside/);
  assert.doesNotMatch(intro.message, /unrelated/);
  const controls = createControls({});
  const preview = controls.preview(
    await smsCallPlan(deps, id, "Tell him I'll be there in five"),
    "owner",
  );
  assert.equal(sent.length, 0);
  await controls.apply(preview.actionId, "owner");
  await assert.rejects(controls.apply(preview.actionId, "owner"));
  assert.deepEqual(sent, [
    { id, text: "I'll be there in five", confirmed: true },
  ]);
  rows.pop();
  assert.equal((await smsCallPlan(deps, id, "Reply hello")).run, undefined);
});
