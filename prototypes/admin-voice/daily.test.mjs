import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dailyStore, briefRequest, briefText } from "./personal/daily.mjs";
import { dailyBoard } from "./personal/dashboard.js";
import { brisbaneDate } from "./model.mjs";
import { airPlan } from "./personal/air.mjs";
import { capabilities } from "./personal/capabilities.mjs";
test("brief cache coalesces fetches and never carries yesterday's mail across Brisbane midnight", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "jarvis-brief-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  let current = new Date("2026-12-31T13:59:00Z"),
    attempts = 0,
    mail = 0;
  const opts = {
    folder,
    now: () => current,
    load: async () => ({ day: brisbaneDate(current), n: ++attempts }),
    mail: async () => {
      mail++;
      return "summary";
    },
  };
  const store = dailyStore(opts);
  await Promise.all([store.get(), store.get(), store.tick()]);
  assert.equal(attempts, 1);
  assert.equal(mail, 1);
  assert.equal((await stat(join(folder, "2026-12-31.json"))).mode & 511, 384);
  assert.equal((await dailyStore(opts).get()).mail, "summary");
  assert.equal(attempts, 1);
  current = new Date("2026-12-31T14:01:00Z");
  const next = await store.get();
  assert.equal(next.day, "2027-01-01");
  assert.equal(next.mail, undefined);
  await store.tick();
  assert.equal(mail, 1);
  current = new Date("2026-12-31T19:01:00Z");
  await store.tick();
  assert.equal(mail, 2);
});
test("daily request phrases and a date-specific brief with no future reminder leakage", () => {
  for (const q of [
    "Brief me",
    "Show today's brief",
    "Give me my daily briefing.",
    "Read my morning brief",
  ])
    assert.ok(briefRequest(q), q);
  assert.ok(!briefRequest("Brief me on football"));
  const day = "2026-12-31",
    record = {
      day,
      compiledAt: day + "T00:00:00Z",
      brief: "Booked",
      tasks: [{ text: "Check stock" }],
      bookings: [],
      portfolio: [],
      requests: [],
      inboxOnline: true,
      textCount: 0,
      mail: "Gmail: Hi",
    };
  assert.match(briefText(record), /Check stock/);
  const board = dailyBoard(
    record,
    {
      eventList: [
        {
          start: "2027-01-01 15:00",
          end: "2027-01-01 16:00",
          title: "Tomorrow",
        },
      ],
      reminderList: [{ title: "Later", due: "2027-01-02" }],
    },
    new Date(day + "T08:00:00+10:00"),
  );
  assert.match(board.title, /2026-12-31/);
  assert.doesNotMatch(JSON.stringify(board), /Tomorrow|Later/);
});
test("Mac hands use scoped operations and exact shortcut confirmation", async () => {
  const calls = [],
    send = async (r) => {
      calls.push(r);
      return { message: "ok", names: ["Test", "sync calendar to brain"] };
    };
  const ask = (q) => airPlan(q, send, { desktop: true });
  await ask("List my Downloads.");
  assert.equal(calls.at(-1).op, "files");
  await ask("Find invoice in my Documents");
  assert.equal(calls.at(-1).query, "invoice");
  await ask("Reveal my latest download");
  assert.equal(calls.at(-1).op, "reveal");
  await ask("Open example.com");
  assert.equal(calls.at(-1).value, "https://example.com");
  const read = await ask("Read notes dot txt in Downloads");
  assert.equal(read.privateFile, true);
  assert.equal(calls.at(-1).value, "~/Downloads/notes.txt");
  const task = await ask("Start a Mac task, review this project");
  assert.equal(task.confirmLabel, "Start Mac task");
  const shortcut = await ask("Run Mac shortcut test");
  assert.equal(calls.at(-1).op, "shortcuts");
  await shortcut.run();
  assert.equal(calls.at(-1).op, "shortcut");
  assert.equal(
    (await ask("Run Mac shortcut sync calendar to brain")).run,
    undefined,
  );
  assert.equal(await ask("Do not run shortcut Test"), null);
});
test("connection view reports missing connectors without claiming success", async () => {
  const offline = async () => {
    throw Error("offline");
  };
  const b = await capabilities({
    air: offline,
    portfolio: offline,
    read: offline,
    feed: offline,
    brief: offline,
  });
  assert.match(b.summary, /unavailable/);
  assert.equal(b.metrics[0][1], "Offline");
});
test("natural daily brief questions and conversational dictation bypass general chat", () => {
  for (const prompt of [
    "What’s my daily brief?",
    "Hey, Jarvis, could you please give me my daily brief for today?",
    "Can I get a briefing for today?",
    "Let's do my morning briefing",
    "Read out today's brief, please.",
    "Can you pull up the daily brief on screen?",
    "Give me a daily brief with Studio jobs and bookings",
  ]) {
    assert.ok(briefRequest(prompt), prompt);
  }
  for (const prompt of [
    "Write a brief for a client",
    "Don't give me my daily brief",
    "Send my daily brief",
    "What is tomorrow's briefing?",
    "Brief me on the project",
    "Why did my daily brief fail?",
  ])
    assert.equal(briefRequest(prompt), false, prompt);
});
test("Studio reports distinct unavailable and empty states", async () => {
  const { studioBrief } = await import("./personal/knowledge.mjs");
  assert.deepEqual(await studioBrief(async () => []), []);
  assert.deepEqual(
    await studioBrief(async () => [
      { status: "published" },
      { status: "publish_requested" },
      { status: "published" },
    ]),
    ["2 published", "1 publish requested"],
  );
  await assert.rejects(
    studioBrief(async () => {
      throw Error("offline");
    }),
  );
});

test("morning check-in opens the private brief before model and voice routing", async () => {
  const { privateTurn } = await import("./personal/turn.mjs");
  const { hermesRoute } = await import("./personal/hermes.mjs");
  for (const message of [
    "Morning Jarvis, what’s going on today?",
    "What's happening today?",
    "What needs my attention today?",
    "What should I focus on today?",
  ]) {
    assert.ok(briefRequest(message));
    for (const spoken of [false, true]) {
      const outcome = await privateTurn(
        { message, spoken },
        { runtime: {}, hermesRoute, voice: {} },
      );
      assert.equal(outcome.route, "brief");
    }
  }
  for (const message of [
    "What's going on today with Veylit?",
    "What's happening tomorrow?",
    "Don't tell me what's happening today",
    "Send what's happening today",
  ])
    assert.ok(!briefRequest(message));
});

test("brief separates due work, booked value, recent progress and old next steps", () => {
  const day = "2027-01-01";
  const project = (title, date, next, status = "Active") => ({
    title,
    status,
    next,
    updates: [{ date, summary: "Finished testing" }],
  });
  const record = {
    day,
    compiledAt: day + "T00:00Z",
    brief: "Today you have 2 confirmed, $65 in known prices and 0 pending. Next up is PrivateClient.",
    bookings: [],
    tasks: [{ text: "Done task", done: true }, { text: "Buy supplies" }],
    requests: [{ timeSlot: day + " 4:00 PM" }],
    inboxOnline: true,
    textCount: 2,
    portfolio: [
      project("Old", "2026-12-18", "Review proposal"),
      project("Closed", "2026-10-01", "Never", "Completed"),
      project("Current", "2026-12-31", ""),
      project("Future", "2027-01-02", "Never"),
    ],
  };
  const board = dailyBoard(record, {
    reminderList: [
      { title: "Return call", due: "2026-12-31" },
      { title: "Future task", due: "2027-01-02" },
    ],
  });
  assert.match(board.summary, /First priority · Return call/);
  assert.match(board.summary, /\$65 in known prices/);
  assert.match(board.summary, /1 booking awaiting review/);
  assert.doesNotMatch(board.summary, /Future|Done task|PrivateClient/);
  const text = briefText(record);
  assert.match(text, /Yesterday · Finished testing/);
  assert.match(text, /Still relevant\? Old/);
  assert.doesNotMatch(text, /Never/);
  assert.match(text, /First priority · Buy supplies/);
  const missing = briefText({
    ...record,
    portfolio: null,
    tasks: [],
    requests: null,
    inboxOnline: false,
  });
  assert.match(missing, /Texts unavailable. Booking requests unavailable/);
  assert.doesNotMatch(missing, /First priority/);
});
