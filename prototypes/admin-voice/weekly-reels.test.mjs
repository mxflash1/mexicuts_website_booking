import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { weeklyReels } from "./personal/weekly-reels.mjs";
import { jarvis } from "./jarvis.mjs";
test("Monday owner briefing requires the exact current pitch and a single immediate yes", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "weekly-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const week = "2027-01-11",
    dir = path.join(root, week),
    hook = path.join(root, "hook");
  await mkdir(dir);
  await writeFile(hook, "https://example.invalid/");
  const ideas = ["Guards.", "Dryers.", "Grey."].map((pitch) => ({
    pitch,
    source: "https://example.org",
    script: "Test.",
    claim: "Test",
    action: "Test",
    caption: "Test",
  }));
  const save = () =>
    writeFile(path.join(dir, "plan.json"), JSON.stringify({ week, ideas }));
  let time = Date.parse("2027-01-04T08:01:00+10:00"),
    count = 0;
  const reply = weeklyReels({
    root,
    hook,
    now: () => time,
    send: async () => {
      count++;
      return { ok: true };
    },
  });
  const brief = jarvis("Morning briefing", {
    today: "2027-01-04",
    loadedAt: "2027-01-03T22:00:00Z",
    bookings: [],
    availability: { dateOverrides: {} },
  }).message;
  const pitch = async () => [
    { role: "assistant", text: await reply("a", "brief me", [], brief) },
  ];
  assert.equal((await pitch())[0].text, brief);
  await save();
  let h = await pitch();
  assert.match(h[0].text, /11 January.*Guards.*Dryers.*Grey/);
  assert.equal(await reply("b", "yes", h), null);
  assert.equal(await reply("a", "yes", []), null);
  h = await pitch();
  ideas[0].script = "Changed.";
  await save();
  assert.match(await reply("a", "yes", h), /changed/);
  h = await pitch();
  time += 1800001;
  assert.match(await reply("a", "yes", h), /expired/);
  h = await pitch();
  assert.equal(count, 0);
  assert.match(await reply("a", "Yes.", h), /queued/);
  assert.equal(await reply("a", "yes", h), null);
  assert.match((await pitch())[0].text, /already approved/);
  assert.equal(count, 1);
  assert.equal(
    JSON.parse(await readFile(path.join(dir, "approved.json"))).takes,
    3,
  );
  time += 86400000;
  assert.equal((await pitch())[0].text, brief);
});
