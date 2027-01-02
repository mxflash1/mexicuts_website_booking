import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { clientDMs, priority } from "./personal/client-dms.mjs";
import { createControls } from "./personal/controls.mjs";
test("only actionable MexiCuts enquiries trigger alerts", () => {
  for (const s of [
    "Hi bro",
    "Are you open for dinner?",
    "Love the buzz cut",
    "See you today",
    "You: Can you fit me in today?",
    "great haircut",
    "love your fade",
    "football training today",
    "Book a sales call today",
    "Can you fit me in today for football practice?",
  ])
    assert.equal(priority(s), null, s);
  for (const s of [
    "Hi. Are you open for a buzz cut ? Thanks",
    "Hi, are you open for a buzz cut? Thanks.",
    "Are you open for a buzzcut?",
    "Any availability next week?",
    "How much is a haircut?",
    "Can I book in tomorrow?",
    "What is your availability?",
    "Can you fit me in today?",
    "Do you have any spots tonight?",
    "Could I get a haircut this afternoon?",
  ])
    assert.equal(priority(s), "alert", s);
  for (const s of [
    "Can you fit me in right now?",
    "I am outside for my haircut",
    "Running late for my haircut",
  ])
    assert.equal(priority(s), "call", s);
});
test("baseline, personal filtering, calls, previews, stale messages and single use", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "clients-")), "state");
  const sent = [],
    pushes = [];
  let clock = Date.now();
  const rows = [
    {
      name: "Fixture",
      key: "1",
      text: "Can you fit me in today?",
      unread: true,
      time: "now",
    },
  ];
  const inbox = clientDMs({
    file,
    now: () => clock,
    callDuringCut: async id => { pushes.push(["voip", undefined, id]); return true; },
    native: {
      socialReady: () => true,
      post: async (...args) => {
        pushes.push(args);
        return true;
      },
    },
    invoke: async (req) => {
      if (req.op === "scanSocial")
        return JSON.stringify(
          req.platform === "Instagram" && req.section === "Primary" ? rows : [],
        );
      sent.push(req);
      return "submitted";
    },
  });
  await inbox.tick();
  assert.equal(pushes.length, 0);
  rows[0].text = "Can we go to the beach today?";
  await inbox.tick();
  assert.equal(pushes.length, 0);
  rows[0].text = "Any spots right now?";
  await inbox.tick();
  await inbox.tick();
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0][0], "alert");
  const id = pushes[0][2];
  const controls = createControls({});
  assert.match(inbox.plan("Review client DM", id).message, /spots right now/);
  const make = () =>
    controls.preview(inbox.plan("Reply: 4pm works", id), "owner").actionId;
  const a = make(),
    b = make();
  assert.equal(sent.length, 0);
  await assert.rejects(controls.apply(a, "other"));
  await controls.apply(a, "owner");
  await assert.rejects(controls.apply(a, "owner"));
  await controls.apply(b, "owner");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body, "4pm works");
  rows[0].text = "What is your availability next week?";
  await inbox.tick();
  assert.equal(pushes[1][0], "alert");
  const old = controls.preview(
    inbox.plan("Reply: I will check", pushes[1][2]),
    "owner",
  );
  rows[0].text = "Never mind";
  await inbox.tick();
  await controls.apply(old.actionId, "owner");
  assert.equal(sent.length, 1);
  clock += 86400001;
  assert.equal(inbox.plan("Reply: hi", id).run, undefined);
});

test("direct buzz-cut enquiries notify MexiSuite once, delayed sync stays reviewable", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "clients-")), "state");
  const posts = [], rows = [];
  const inbox = clientDMs({
    file, messages: true,
    native: { post: async (...args) => { posts.push(args); return true; } },
    invoke: async req => JSON.stringify(req.platform === "iMessage" ? rows : []),
  });
  await inbox.tick();
  rows.push({ name: "Client", key: "+61400000001", messageId: "a", time: "recent",
    created: Date.now(), text: "Hi. Are you open for a buzz cut ? Thanks" });
  await inbox.tick();
  await inbox.tick();
  assert.equal(posts.length, 1);
  assert.equal(posts[0][0], "alert");
  assert.equal(posts[0][2], inbox.queue().items[0].id);
  assert.deepEqual(posts[0][3], { suiteOnly: true });
  rows.push({ ...rows[0], key: "+61400000002", messageId: "b", created: Date.now() - 3600000 });
  await inbox.tick();
  assert.equal(inbox.queue().items.length, 2);
  assert.equal(posts.length, 1);
});
