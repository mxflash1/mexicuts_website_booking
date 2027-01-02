import test from "node:test";
import assert from "node:assert/strict";
import { createControls } from "./personal/controls.mjs";
import { prepareMetricool, operations } from "./personal/metricool.mjs";
import { instagramPost } from "./personal/instagram-post.mjs";

const input = { operation: "createBrandTags", request: "Create tag Summer" };
const args = { blogId: "8431386", names: ["Summer"] };
const describe = async () => ({
  properties: { blogId: { type: "string" }, names: { type: "array" } },
  required: ["blogId", "names"],
});
const reader = (value) => async (prompt, schema, signal, source) => {
  assert.equal(source, "metricool");
  return { summary: "Summer", payload: JSON.stringify(value) };
};
test("owner confirmation binds one exact Metricool write, cancel and replay do nothing", async () => {
  const calls = [];
  const preview = await prepareMetricool(input, undefined, {
    describe,
    read: reader(args),
    write: async (...a) => {
      calls.push(a);
      return { content: [{ type: "text", text: "CREATED" }] };
    },
  });
  assert.equal(operations.length, 8);
  const controls = createControls({});
  const first = controls.preview(preview, "owner");
  assert.ok(controls.cancel(first.actionId, "owner"));
  await assert.rejects(controls.apply(first.actionId, "owner"));
  const second = controls.preview(preview, "owner");
  await assert.rejects(controls.apply(second.actionId, "other"));
  assert.deepEqual(calls, []);
  assert.match(
    (await controls.apply(second.actionId, "owner")).message,
    /CREATED/,
  );
  await assert.rejects(controls.apply(second.actionId, "owner"));
  assert.deepEqual(calls, [["createBrandTags", args]]);
});
test("reject unknown tools, wrong brands, file uploads and malformed requests", async () => {
  for (const value of [
    { ...args, blogId: "2" },
    { ...args, mediaFiles: ["/tmp/file"] },
    { ...args, names: [] },
    { ...args, names: "a" },
  ])
    await assert.rejects(
      prepareMetricool(input, undefined, { describe, read: reader(value) }),
    );
  await assert.rejects(
    prepareMetricool({ ...input, operation: "getBrandSettings" }, undefined, {
      describe,
      read: reader(args),
    }),
  );
});
test("an uncertain write never retries", async () => {
  let count = 0;
  const p = await prepareMetricool(input, undefined, {
    describe,
    read: reader(args),
    write: async () => {
      count++;
      throw Error("private");
    },
  });
  assert.match(await p.run(), /Check Metricool/);
  assert.equal(count, 1);
});
const post = {
  title: "Why the hook? · MexiCuts",
  kind: "trial",
  status: "published",
  providers: [
    {
      network: "instagram",
      status: "PUBLISHED",
      publicUrl: "https://www.instagram.com/reel/abc12345/",
    },
  ],
};
const query = { operation: "shareTrial", request: "Why the hook?" };
test("Instagram lookup selects only the trial, revalidates after confirmation and never uses generic share", async () => {
  const calls = [];
  const read = async () => [post, { ...post, kind: "regular" }];
  const invoke = async (req) => {
    calls.push(req);
    return req.op === "inspectPost"
      ? JSON.stringify({
          verified: true,
          actions: req.path.startsWith("/p/")
            ? ["Share to..."]
            : ["Share to everyone"],
        })
      : "unavailable";
  };
  const plan = await instagramPost(query, { read, invoke });
  assert.equal(plan.confirmLabel, "Share to everyone");
  assert.deepEqual(
    calls.map((c) => c.op),
    ["inspectPost", "inspectPost"],
  );
  assert.match(await plan.run(), /Check Instagram/);
  assert.deepEqual(calls.at(-1), {
    platform: "Instagram",
    path: "/reel/abc12345/",
    op: "applyPost",
    confirmed: true,
    label: "Share to everyone",
  });
});
test("missing, ambiguous and unavailable Instagram controls never write", async () => {
  for (const posts of [
    [],
    [post, post],
    [post],
    [{ ...post, status: "scheduled" }],
  ]) {
    const plan = await instagramPost(query, {
      read: async () => posts,
      invoke: async (req) => {
        assert.equal(req.op, "inspectPost");
        return JSON.stringify({ verified: true, actions: ["Share to..."] });
      },
    });
    assert.equal(plan.run, undefined);
  }
});

test("trial sharing previews the exact post and requires a fresh owner confirmation", async () => {
  const calls = [];
  const controls = createControls({});
  const plan = await instagramPost(query, {
    read: async () => [post],
    invoke: async (req) => {
      calls.push(req);
      return req.op === "inspectPost"
        ? JSON.stringify({
            verified: true,
            insights: "opened",
            actions: ["Share to everyone"],
          })
        : "verified";
    },
  });
  const preview = controls.preview(plan, "owner");
  assert.match(preview.message, /abc12345/);
  assert.deepEqual(
    calls.map((r) => r.op),
    ["inspectPost"],
  );
  await assert.rejects(controls.apply(preview.actionId, "different"));
  assert.match(
    (await controls.apply(preview.actionId, "owner")).message,
    /Instagram confirmed/,
  );
  await assert.rejects(controls.apply(preview.actionId, "owner"));
  assert.deepEqual(
    calls.map((r) => r.op),
    ["inspectPost", "applyPost"],
  );
});
test("missing share button after opening Insights never creates a replacement", async () => {
  const plan = await instagramPost(query, {
    read: async () => [post],
    invoke: async (req) => {
      assert.equal(req.op, "inspectPost");
      return JSON.stringify({
        verified: true,
        insights: "opened",
        actions: ["Share to everyone automatically"],
      });
    },
  });
  assert.match(plan.message, /opened Insights/);
  assert.equal(plan.run, undefined);
});
