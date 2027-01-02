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
    callDuringCut: async (id) => {
      pushes.push(["voip", undefined, id]);
      return true;
    },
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
  const posts = [],
    rows = [];
  const inbox = clientDMs({
    file,
    messages: true,
    native: {
      post: async (...args) => {
        posts.push(args);
        return true;
      },
    },
    invoke: async (req) =>
      JSON.stringify(req.platform === "iMessage" ? rows : []),
  });
  await inbox.tick();
  rows.push({
    name: "Client",
    key: "+61400000001",
    messageId: "a",
    time: "recent",
    created: Date.now(),
    text: "Hi. Are you open for a buzz cut ? Thanks",
  });
  await inbox.tick();
  await inbox.tick();
  assert.equal(posts.length, 1);
  assert.equal(posts[0][0], "alert");
  assert.equal(posts[0][2], inbox.queue().items[0].id);
  assert.deepEqual(posts[0][3], { suiteOnly: true });
  rows.push({
    ...rows[0],
    key: "+61400000002",
    messageId: "b",
    created: Date.now() - 3600000,
  });
  await inbox.tick();
  assert.equal(inbox.queue().items.length, 2);
  assert.equal(posts.length, 1);
});

test("Instagram message counts alert once without an unread badge and cannot be replied to blindly", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "ig-count-")), "state");
  const pushes = [];
  const rows = [];
  const create = () =>
    clientDMs({
      file,
      native: {
        post: async (...args) => {
          pushes.push(args);
          return true;
        },
      },
      invoke: async ({ op, platform, section }) => {
        assert.equal(op, "scanSocial");
        return JSON.stringify(
          platform === "Instagram" && section === "Primary" ? rows : [],
        );
      },
    });
  let inbox = create();
  await inbox.tick();
  rows.push({
    key: "test",
    name: "Test",
    text: "2 new messages",
    unread: false,
    time: "3m",
  });
  await inbox.tick();
  inbox = create();
  await inbox.tick();
  assert.equal(pushes.length, 1);
  const [item] = inbox.queue().items;
  assert.equal(item.hidden, true);
  assert.equal(inbox.manualReply(item.id, "Test").run, undefined);
  rows[0].text = "When can you fit me in for a cut?";
  await inbox.tick();
  assert.equal(pushes.length, 1);
  const [actual] = inbox.queue().items;
  assert.equal(actual.id, item.id);
  assert.equal(actual.text, rows[0].text);
  assert.equal(actual.history.length, 0);
  assert.equal(typeof inbox.manualReply(actual.id, "Test").run, "function");
  rows[0].text = "You: test reply";
  await inbox.tick();
  assert.equal(inbox.queue().items.length, 0);
  assert.equal(pushes.length, 1);
});

test("Instagram keeps a short follow-up replyable without repeating the push or reusing old approval", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "ig-follow-")), "state");
  const rows = [],
    pushes = [];
  const inbox = clientDMs({
    file,
    native: {
      post: async (...args) => {
        pushes.push(args);
        return true;
      },
    },
    invoke: async ({ op, platform, section }) => {
      assert.equal(op, "scanSocial");
      return JSON.stringify(
        platform === "Instagram" && section === "Primary" ? rows : [],
      );
    },
  });
  await inbox.tick();
  rows.push({
    key: "sample",
    name: "Test",
    text: "When can you fit me in for a cut?",
    time: "1m",
    unread: false,
  });
  await inbox.tick();
  const first = inbox.queue().items[0];
  const old = inbox.manualReply(first.id, "old");
  rows[0].text = "Friday at 3pm?";
  await inbox.tick();
  const latest = inbox.queue().items[0];
  assert.equal(latest.text, rows[0].text);
  assert.equal(latest.history[0].text, first.text);
  assert.match(await old.run(), /Nothing sent/);
  assert.equal(typeof inbox.manualReply(latest.id, "test").run, "function");
  assert.equal(pushes.length, 1);
  rows[0].text = "Never mind";
  await inbox.tick();
  assert.equal(inbox.queue().items.length, 0);
});

test("a mixed contact keeps only booking messages and can resume the same chat after restart", async (t) => {
  const { readFileSync, rmSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "mx-mixed-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "state"),
    rows = [],
    sent = [],
    pushes = [];
  const create = () =>
    clientDMs({
      file,
      native: {
        post: async (...args) => {
          pushes.push(args);
          return true;
        },
      },
      invoke: async (req) => {
        if (req.op === "scanSocial")
          return JSON.stringify(
            req.platform === "Instagram" && req.section === "Primary"
              ? rows
              : [],
          );
        sent.push(req);
        return "Submitted";
      },
    });
  let api = create();
  await api.tick();
  const row = {
    name: "Sample",
    key: "one",
    text: "Want dinner tonight?",
    unread: true,
    time: "1m",
  };
  rows.push(row);
  await api.tick();
  assert.equal(api.queue().items.length, 0);
  row.text = "Can I get a fade Friday? Want dinner tonight?";
  await api.tick();
  const first = api.queue().items[0];
  assert.equal(first.text, "Can I get a fade Friday?");
  const old = api.manualReply(first.id, "old");
  row.text = "Better be good";
  await api.tick();
  assert.match(await old.run(), /Nothing sent/);
  assert.equal(api.queue().items.length, 0);
  assert.equal(pushes.length, 1);
  assert.doesNotMatch(readFileSync(file, "utf8"), /dinner|Better be good/);
  api = create();
  await api.tick();
  const chat = api.queue().archive[0];
  assert.equal(chat.conversation, first.conversation);
  assert.equal(chat.history.length, 1);
  const reply = api.manualReply(chat.replyID, "3pm works");
  await reply.run();
  await reply.run();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].key, "one");
  assert.equal(api.queue().archive[0].history.at(-1).direction, "out");
  const stale = api.manualReply(api.queue().archive[0].replyID, "Follow-up");
  row.text = "Can we do 4pm?";
  assert.match(await stale.run(), /Nothing sent/);
  assert.equal(sent.length, 1);
  await api.tick();
  assert.equal(api.queue().items[0].text, row.text);
});

test("revealing grouped Instagram messages only inspects the selected chat", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "ig-reveal-")), "state");
  const rows = [],
    actions = [];
  const api = clientDMs({
    file,
    native: { post: async () => true },
    invoke: async (req) => {
      if (req.op === "scanSocial")
        return JSON.stringify(
          req.platform === "Instagram" && req.section === "Primary" ? rows : [],
        );
      actions.push(req);
      rows[0].text = "Any slots for a haircut tomorrow?";
      return "updated";
    },
  });
  await api.tick();
  rows.push({ key: "one", name: "Test", time: "now", text: "2 new messages" });
  await api.tick();
  const id = api.queue().items[0].id;
  await api.reveal(id);
  assert.deepEqual(
    actions.map((x) => [x.op, x.key, x.body]),
    [["inspectSocial", "one", undefined]],
  );
  assert.equal(api.queue().items[0].text, rows[0].text);
  assert.equal(api.queue().items[0].hidden, false);
});

test("accepted TikTok chats regain a reply route without another send or a scheduled poll", async () => {
  const row = {key:"thread",name:"Fixture",text:"Can I book a haircut?"};
  let sent = 0, pause;
  const api = clientDMs({
    file:join(mkdtempSync(join(tmpdir(),"handoff-")),"state"),
    native:{post:async()=>true},
    invoke:async req=>{
      if(req.op==="sendSocial") {
        if(req.acceptRequest) return "tiktok:accepted";
        sent++;
        return "Reply appeared in the conversation.";
      }
      if(req.platform!=="TikTok") return "[]";
      if(req.section==="Requests")return JSON.stringify(sent?[]:[row]);
      if(!sent)return "[]";
      if(pause)await pause;
      return JSON.stringify([{...row,text:"Tuesday works"}]);
    },
  });
  await api.tick();
  await api.manualReply(api.queue().items[0].id,"Tuesday works").run();
  await new Promise(resolve=>setImmediate(resolve));
  const id=api.queue().archive[0].replyID;
  assert.match(id,/^chat-/);
  let release;
  pause=new Promise(resolve=>{release=resolve});
  const tick=api.tick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(api.queue().archive[0].replyID,id);
  release();
  await tick;
  assert.equal(api.queue().archive[0].replyID,id);
  assert.equal(sent,1);
});

test("back-to-back TikTok replies each use the newest preview, never a previous send", async () => {
  const row = { key: "tt", name: "Test", text: "Any haircut spots today?", unread: true };
  const sends = [];
  let initial = true;
  const api = clientDMs({
    file: join(mkdtempSync(join(tmpdir(), "rapid-")), "state"),
    native: { post: async () => true },
    invoke: async (req) => {
      if (req.platform !== "TikTok" || req.section !== "Primary") return "[]";
      if (req.op === "scanSocial") return JSON.stringify(initial ? [] : [row]);
      assert.equal(req.text, row.text);
      sends.push(req.body);
      row.text = req.body;
      row.unread = false;
      return "Reply appeared in the conversation.";
    },
  });
  await api.tick();
  initial = false;
  await api.tick();
  let id = api.queue().items[0].id;
  const messages = ["Tuesday works", "example.test", "Book here"];
  for (const body of messages) {
    const plan = api.manualReply(id, body);
    assert.match(await plan.run(), /appeared/);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(api.manualReply(id, body).run, undefined);
    id = api.queue().archive[0].replyID;
    assert.match(id, /^chat-/);
  }
  assert.deepEqual(sends, messages);
  const stale = api.manualReply(id, "Not reviewed");
  row.text = "What about Friday?";
  row.unread = true;
  assert.match(await stale.run(), /Nothing sent/);
  assert.deepEqual(sends, messages);
});

test("archived chats stay replyable across restarts, scans and our replies, returning on client activity", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "archive-")), "state");
  const row = { key: "tt", name: "Test", text: "Any haircut spots today?", unread: true };
  const pushes = [];
  let initial = true;
  const make = () => clientDMs({
    file, native: { post: async (...args) => { pushes.push(args); return true; } },
    invoke: async req => {
      if (req.op === "sendSocial") {
        row.text = req.body;
        row.unread = false;
        return "Reply appeared in the conversation.";
      }
      return JSON.stringify(!initial && req.platform==="TikTok" && req.section==="Primary" ? [row] : []);
    },
  });
  let api = make();
  await api.tick();
  initial=false;
  await api.tick();
  const first=api.queue().items[0];
  const input={rows:[{...first,archived:false}],archive:true};
  assert.equal(api.setArchived(input),null);
  api=make();
  await api.tick();
  assert.equal(api.queue().items[0].archived,true);
  assert.equal(pushes.length,1);
  await api.manualReply(first.id,"Friday at 3pm").run();
  await api.tick();
  const chat=api.queue().archive[0];
  assert.equal(chat.archived,true);
  assert.ok(chat.replyID);
  assert.equal(api.setArchived({rows:[chat],archive:false}),null);
  assert.equal(api.queue().archive[0].archived,undefined);
  assert.equal(api.setArchived({rows:[{...chat,archived:false}],archive:true}),null);
  row.text="Are you going to the beach?";row.unread=true;
  await api.tick();
  assert.equal(api.queue().archive[0].archived,true);
  row.text="Can I book a haircut tomorrow?";
  await api.tick();
  assert.equal(api.queue().items[0].archived,undefined);
  assert.equal(pushes.length,2);
  assert.match(api.setArchived(input),/changed/);
  assert.equal(api.queue().items[0].archived,undefined);
});

test("archiving validates every channel, and an incoming message wakes only its own channel",async()=>{
  const file=join(mkdtempSync(join(tmpdir(),"group-")),"state");
  let initial=true;
  const data={Instagram:"Can I book a haircut?",TikTok:"Any haircut spots today?"};
  const api=clientDMs({file,native:{post:async()=>true},invoke:async ({platform,section})=>
    JSON.stringify(!initial && section==="Primary"?[{key:"a",name:"Same",text:data[platform],unread:true}]:[])});
  await api.tick();initial=false;await api.tick();
  const rows=api.queue().items.map(r=>({...r,archived:false}));
  assert.equal(rows.length,2);
  assert.match(api.setArchived({rows:[rows[0],{...rows[1],id:"old"}],archive:true}),/changed/);
  assert.ok(api.queue().items.every(r=>!r.archived));
  assert.equal(api.setArchived({rows,archive:true}),null);
  assert.ok(api.queue().items.every(r=>r.archived));
  data.Instagram="What time can I get a haircut tomorrow?";
  await api.tick();
  assert.deepEqual(api.queue().items.filter(r=>!r.archived).map(r=>r.platform),["Instagram"]);
});
