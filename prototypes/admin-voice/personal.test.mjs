import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  personal,
  isUrgent,
  mobile,
  owner,
  validPush,
  threads,
} from "./personal/service.mjs";
import { brisbaneDate } from "./model.mjs";
const phone = "+61411111111",
  from = "+61422222222",
  number = "+61433333333",
  id = "SM" + "a".repeat(32);
const now = new Date(Date.now() + 86400000);
const date = brisbaneDate(now);
const eight = new Date(date + "T08:00:00+10:00");
const item = { id, from, body: "I'm running late", date: eight.toUTCString() };
const data = {
  bookings: [
    {
      id: "a",
      name: "Alex",
      phone: from,
      status: "approved",
      timeSlot: date + " 08:30 AM",
      price: 40,
    },
  ],
  today: date,
  loadedAt: eight.toISOString(),
  availability: {},
};
async function setup(t) {
  const folder = await mkdtemp(join(tmpdir(), "jarvis-test-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const log = [];
  const fake = {
    inbox: async () => [item],
    sms: async (to, body) => {
      log.push({ to, body });
      return { sid: "sent", status: "queued" };
    },
    call: async (to) => log.push({ to, call: true }),
  };
  const options = {
    folder,
    snapshot: async () => data,
    provider: async () => fake,
    phone,
  };
  return { api: await personal(options), log, fake, options };
}
test("only authenticated owner, valid Australian mobile and allowed push hosts", () => {
  assert.equal(owner({ admin: true, email: "other@example.test" }), false);
  assert.equal(mobile("0411 111 111"), phone);
  assert.equal(mobile("0412"), null);
  assert.equal(
    validPush({
      endpoint: "https://localhost",
      keys: { auth: "a", p256dh: "x" },
    }),
    false,
  );
});
test("routine or unverified texts and future appointments do not call", () => {
  assert.ok(isUrgent(item, data, eight));
  for (const change of [
    { from: phone },
    { body: "Not urgent" },
    { body: "cancel tomorrow" },
    { body: "Thanks" },
    { blocked: true },
  ])
    assert.equal(isUrgent({ ...item, ...change }, data, eight), false);
  assert.equal(isUrgent(item, data, new Date(+eight + 2 * 3600000)), false);
});
test("exclude outgoing, owner, answered and opted-out texts from replies", () => {
  const m = {
    from,
    to: number,
    direction: "inbound",
    sid: id,
    date_created: eight.toUTCString(),
    body: "Stop",
  };
  assert.equal(threads([m], number, phone)[0].blocked, true);
  assert.deepEqual(
    threads(
      [
        m,
        {
          from: number,
          to: from,
          direction: "outbound-api",
          date_created: new Date(+eight + 60000).toUTCString(),
        },
      ],
      number,
      phone,
    ),
    [],
  );
  assert.deepEqual(threads([{ ...m, from: phone }], number, phone), []);
});
test("future booking only notifies, including across restart", async (t) => {
  const { api, log, options, fake } = await setup(t);
  await api.tick(eight);
  await (await personal(options)).tick(eight);
  assert.equal(log.filter((m) => m.call).length, 0);
  assert.equal(log.filter((m) => m.body?.includes("confirmed")).length, 1);
  assert.equal(log.filter(m => m.body?.includes("client ending")).length,1);
  assert.ok(log.every((m) => m.to === phone));
  fake.inbox = async () => [{ ...item, id: "SM" + "b".repeat(32) }];
  await api.tick(new Date(+eight + 60000));
  assert.equal(log.filter((m) => m.call).length, 0);
});
test("reply needs confirmation, binds recipient, and survives parallel taps", async (t) => {
  const { api, log, options } = await setup(t);
  const b = { id, text: "Hi", to: phone };
  await assert.rejects(api.handle("reply", b));
  const attempt = () => api.handle("reply", { ...b, confirmed: true });
  await Promise.allSettled([attempt(), attempt()]);
  assert.deepEqual(log, [{ to: from, body: "Hi" }]);
  await assert.rejects(
    (await personal(options)).handle("reply", { ...b, confirmed: true }),
  );
});
test("stale reply and paused notifications never contact anyone", async (t) => {
  const { api, log, fake } = await setup(t);
  await api.handle("pause", { paused: true });
  await api.tick(eight);
  fake.inbox = async () => [];
  await assert.rejects(
    api.handle("reply", { id, text: "hello", confirmed: true }),
  );
  assert.deepEqual(log, []);
});
test("SMS commands are owner-only, explicit, single use and exact", async (t) => {
  const { api, log, fake } = await setup(t);
  await api.tick(eight);
  const code = log
    .find((x) => x.body?.includes("SEND "))
    .body.match(/SEND (\w+)/)[1];
  const command = {
    from: phone,
    body: "SEND " + code + " See you at 4.",
    direction: "inbound",
    date_created: new Date(+eight + 60000).toUTCString(),
  };
  fake.commands = async () => [
    { ...command, from },
    { ...command, body: "yes" },
  ];
  await api.tick(new Date(+eight + 60000));
  assert.ok(!log.some((x) => x.to === from));
  fake.commands = async () => [command];
  await api.tick(new Date(+eight + 120000));
  await api.tick(new Date(+eight + 180000));
  assert.deepEqual(
    log.filter((x) => x.to === from),
    [{ to: from, body: "See you at 4." }],
  );
});
test("expired SMS approval cannot send", async (t) => {
  const { api, log, fake } = await setup(t);
  await api.tick(eight);
  const code = log
    .find((x) => x.body?.includes("SEND "))
    .body.match(/SEND (\w+)/)[1];
  fake.commands = async () => [
    {
      from: phone,
      body: "SEND " + code + " Hello",
      direction: "inbound",
      date_created: new Date(+eight + 60000).toUTCString(),
    },
  ];
  await api.tick(new Date(+eight + 960000));
  assert.ok(!log.some((x) => x.to === from));
});
test("pre-activation texts are not tasks or reply targets", async (t) => {
  const { api, fake, log } = await setup(t);
  fake.inbox = async () => [{ ...item, date: new Date(Date.now() - 86400000).toUTCString() }];
  const today = await api.handle("today");
  assert.equal(today.inboxOnline, true);
  assert.deepEqual(today.messages, []);
  await assert.rejects(api.handle("reply", { id, text: "Hi", confirmed: true }));
  assert.deepEqual(log, []);
  fake.inbox = async () => [item];
  assert.deepEqual((await api.handle("today")).messages, [{...item, customerMatch:"Booking match · Alex"}]);
});
test("urgent texts and routine reminders use iPhone first without duplicate SMS or calls",async t=>{
 const {options,log}=await setup(t);
 const sent=[];
 const native={post:async(kind,body,ticket)=>{sent.push([kind,body,ticket]);return true}};
 const {haircutCalls}=await import("./personal/haircut-calls.mjs");
 const snapshot=async()=>({...data,bookings:[...data.bookings,{status:"approved",timeSlot:date+" 08:00 AM"}]});
 const api=await personal({...options,snapshot,native,manualOnly:true,callDuringCut:haircutCalls({native,snapshot,clock:()=>eight}).urgent});
 await api.tick(eight);await api.tick(eight);
 assert.equal(sent.filter(([kind])=>kind==="voip").length,0);
 assert.equal(sent.filter(([kind,body,ticket])=>kind==="alert" && ticket===id).length,1);
 assert.equal(log.length,0);
 await api.requestHelp();await api.requestHelp();
 assert.equal(sent.filter(([,body])=>body?.includes("waiting for review")).length,1);
});
