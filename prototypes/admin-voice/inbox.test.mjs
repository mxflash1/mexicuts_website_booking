import test from "node:test";
import assert from "node:assert/strict";
import { inboxPlan } from "./personal/inbox.mjs";
import { createControls } from "./personal/controls.mjs";
import { airPlan } from "./personal/air.mjs";
test("inbox reads stay private and legacy clients receive no messages", async () => {
  const calls = [],
    invoke = async (req) => {
      calls.push(req);
      return "private";
    };
  for (const platform of ["iMessage", "Instagram", "TikTok"]) {
    const q =
      platform === "iMessage"
        ? "Read my iMessages"
        : "Show me my " + platform + " DMs";
    assert.notEqual((await inboxPlan(q, false, invoke)).message, "private");
    assert.deepEqual(await inboxPlan(q, true, invoke), {
      message: "private",
      privateMessage: true,
    });
  }
  assert.deepEqual(
    calls.map((x) => x.platform),
    ["iMessage", "Instagram", "TikTok"],
  );
  assert.equal(await inboxPlan("Draft an Instagram post", true, invoke), null);
  assert.equal(await inboxPlan("Show TikTok analytics", true, invoke), null);
});
test("iMessage binds exact recipient and literal body to a one-use owner preview", async () => {
  const calls = [],
    invoke = async (r) => {
      calls.push(r);
      return "submitted";
    };
  const controls = createControls({});
  const plan = await inboxPlan(
    'Send iMessage to +61 400 000 000: Open Instagram: "test"',
    true,
    invoke,
  );
  const { actionId } = controls.preview(plan, "owner");
  await assert.rejects(controls.apply(actionId, "other"));
  assert.equal(calls.length, 0);
  await controls.apply(actionId, "owner");
  await assert.rejects(controls.apply(actionId, "owner"));
  assert.deepEqual(calls, [
    {
      platform: "iMessage",
      op: "send",
      to: "+61400000000",
      body: 'Open Instagram: "test"',
    },
  ]);
  for (const text of [
    "Send iMessage to Joe: hi",
    "Do not send iMessage to +61400000000: hi",
    "Send iMessage to +61400000000: ",
  ])
    assert.equal((await inboxPlan(text, true, invoke)).run, undefined);
});
test("social body cannot redirect the draft and never triggers send", async () => {
  const calls = [];
  await inboxPlan("Draft TikTok DM: Instagram and iMessage", true, async (r) =>
    calls.push(r),
  );
  assert.deepEqual(calls, [
    { platform: "TikTok", op: "draft", body: "Instagram and iMessage" },
  ]);
});
test("downloads use verified Willow check, clarify unknown references or preview Mac task", async () => {
  const fn = async (r) => r;
  assert.equal(
    (await airPlan("download Willow Voice on my home laptop", fn)).op,
    "willow",
  );
  assert.match(
    (await airPlan("download it", fn, { desktop: true })).message,
    /Which app/,
  );
  assert.equal(
    (await airPlan("install something else", fn, { desktop: true }))
      .confirmLabel,
    "Start Mac task",
  );
});
