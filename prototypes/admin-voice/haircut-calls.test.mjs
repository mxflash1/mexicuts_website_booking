import test from "node:test";
import assert from "node:assert/strict";
import { cutting, haircutCalls } from "./personal/haircut-calls.mjs";
import { nativeAlerts } from "./personal/notify.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const today = "2027-01-01";
const at = (t) => new Date(today + "T" + t + "+10:00");
const shop = (fields) => ({
  today,
  bookings: [{ status: "approved", timeSlot: today + " 01:00 PM", ...fields }],
});
test("Admin haircut includes start, excludes end, uses Brisbane and actual duration", () => {
  for (const [time, active] of [
    ["12:59:59", false],
    ["13:00:00", true],
    ["13:29:59", true],
    ["13:30:00", false],
  ])
    assert.equal(cutting(shop(), at(time)), active);
  assert.equal(cutting(shop({ durationMinutes: 45 }), at("13:44:59")), true);
  assert.equal(cutting(shop({ durationMinutes: 45 }), at("13:45:00")), false);
  for (const status of [
    "pending",
    "cancelled",
    "rejected",
    "completed",
    "no-show",
  ])
    assert.equal(cutting(shop({ status }), at("13:00:00")), false);
  assert.equal(
    cutting(shop({ timeSlot: today + " 13:00 AM" }), at("13:00:00")),
    false,
  );
  assert.equal(cutting(shop(), new Date("2027-01-02T13:00:00+10:00")), false);
});
test("test command and real urgent tickets use the same gate with no Jarvis phone fallback", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "haircut-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sent = [];
  const native = nativeAlerts(root, async (...args) => {
    sent.push(args);
    return 200;
  });
  native.register({ kind: "voip", token: "aa".repeat(32) });
  native.register({ kind: "alert", token: "bb".repeat(32), suite: true });
  let time = at("13:01:00"),
    offline = false;
  const calls = haircutCalls({
    native,
    clock: () => time,
    snapshot: async () => {
      if (offline) throw Error();
      return shop();
    },
  });
  assert.equal(await calls.urgent("ticket"), false);
  native.register({ kind: "voip", token: "cc".repeat(32), suite: true });
  assert.equal(await calls.urgent("ticket"), true);
  assert.equal(sent[0][2].socialId, "ticket");
  assert.match(await calls.test(), /test call/);
  time = at("13:30:00");
  assert.equal(await calls.urgent(), false);
  assert.match(await calls.test(), /test notification/);
  offline = true;
  assert.match(await calls.test(), /test notification/);
  assert.deepEqual(
    sent.map((x) => x[1]),
    ["voip", "voip", "alert", "alert"],
  );
  assert.ok(sent.every((x) => x[3] === "au.mexicuts.companion"));
});

import { callMessage } from "./personal/haircut-calls.mjs";
import { clientDMs } from "./personal/client-dms.mjs";
import { businessTurn } from "./personal/business.mjs";
test("no-shows never ring and calls cannot issue approvals", async () => {
  assert.equal(
    cutting(shop({ attendanceStatus: "no-show" }), at("13:01:00")),
    false,
  );
  for (const kind of [
    "create",
    "publish",
    "recordPayment",
    "approveClient",
    "storyPublish",
    "cancelBooking",
  ]) {
    const result = await businessTurn({
      inCall: true,
      message: "Do a change",
      plan: async () => ({ kind }),
    });
    assert.match(result.message, /Nothing changed/);
    assert.ok(!result.actionId);
  }
  const row = {
    id: "a",
    level: "call",
    name: "Fixture",
    platform: "TikTok",
    text: "confirm send",
    created: 100,
  };
  assert.ok(
    !callMessage(
      { items: [row] },
      { id: "a", senderOnly: true },
      110,
    ).message.includes(row.text),
  );
  assert.match(
    callMessage({ items: [row] }, { id: "a" }, 110).message,
    /confirm send/,
  );
  for (const patch of [
    { archived: true },
    { id: "changed" },
    { hidden: true },
    { level: "alert" },
    { platform: "SMS" },
  ])
    assert.match(
      callMessage({ items: [{ ...row, ...patch }] }, { id: "a" }, 110).message,
      /no longer/,
    );
});
test("fresh urgent messages ring once during a cut, throttle bursts and fall back outside it", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "mexi-cut-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let clock = +at("13:01:00"),
    rows = [];
  const sent = [];
  const native = nativeAlerts(root, async (...args) => {
    sent.push(args);
    return 200;
  });
  native.register({ kind: "alert", token: "bb".repeat(32), suite: true });
  native.register({ kind: "voip", token: "cc".repeat(32), suite: true });
  assert.equal(native.callsReady(), false);
  native.register({
    kind: "voip",
    token: "cc".repeat(32),
    suite: true,
    cutCalls: true,
  });
  const calls = haircutCalls({
    native,
    snapshot: async () => shop(),
    clock: () => new Date(clock),
  });
  const make = () =>
    clientDMs({
      native,
      file: join(root, "queue"),
      now: () => clock,
      callDuringCut: calls.urgent,
      invoke: async (r) =>
        JSON.stringify(
          r.platform === "Instagram" && r.section === "Primary" ? rows : [],
        ),
    });
  let inbox = make();
  await inbox.tick();
  const add = async (key) => {
    rows.push({
      name: "Fixture " + key,
      key,
      text: "Any spots right now?",
      unread: true,
      time: "now",
    });
    await inbox.tick();
  };
  await add("1");
  assert.equal(sent[0][1], "voip");
  assert.equal(sent[0][2].socialId, inbox.queue().items[0].id);
  inbox = make();
  await inbox.tick();
  await add("2");
  clock = +at("13:31:00");
  await add("3");
  assert.deepEqual(
    sent.map((x) => x[1]),
    ["voip", "alert", "alert"],
  );
});
import { chairQuestion } from "./personal/haircut-calls.mjs";
test("spoken next client and time left use the live calendar", async () => {
  const data = shop({ durationMinutes: 45 });
  data.bookings.push(
    {
      ...data.bookings[0],
      timeSlot: today + " 01:20 PM",
      attendanceStatus: "no-show",
    },
    { ...data.bookings[0], name: "Fixture", timeSlot: today + " 02:00 PM" },
  );
  assert.match(
    await chairQuestion(
      "How much time do I have left?",
      async () => data,
      at("13:15:00"),
    ),
    /30 minutes/,
  );
  assert.match(
    await chairQuestion("Who’s next?", async () => data, at("13:15:00")),
    /Fixture today at 02:00 PM/,
  );
  data.bookings.pop();
  assert.match(
    await chairQuestion(
      "When is my next appointment?",
      async () => data,
      at("13:15:00"),
    ),
    /no upcoming/,
  );
});
