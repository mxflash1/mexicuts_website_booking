import test from "node:test";
import assert from "node:assert/strict";
import { planner } from "./personal/t3-assistant.mjs";
import { privateTurn } from "./personal/turn.mjs";
const config = {
  threadId: "mcp:00000000-0000-0000-0000-000000000000",
  projectId: "project",
};
const turn = {
  message: "What should I focus on?",
  runtime: {
    catalog: [
      { name: "tasks", permission: "read" },
      { name: "shop", permission: "preview" },
    ],
    observations: [],
    remaining: 3,
  },
};
function fixture(output, extra = {}) {
  const sent = [],
    passed = [];
  const plan = planner(
    config,
    async (input) => {
      passed.push(input);
      return { message: "review" };
    },
    async (args, data) => {
      if (args[1] === "show")
        return {
          thread: { ...config, runtimeMode: "approval-required", ...extra },
        };
      sent.push({ args, data });
      return { threadId: config.threadId, status: "completed", output };
    },
  );
  return { sent, passed, plan };
}
test("T3 receives the owner turn on stdin and cannot manufacture an action", async () => {
  const { sent, plan } = fixture({
    route: "answer",
    answer: "Check the open tasks",
    actionId: "fake",
    run: "send",
  });
  assert.deepEqual(await plan(turn), {
    message: "Check the open tasks",
    usedTool: "t3_assistant",
  });
  assert.ok(sent[0].data.includes(turn.message));
  assert.ok(!sent[0].args.join(" ").includes(turn.message));
  assert.equal(sent[0].args.at(-1), "-");
});
test("only named reads are allowed and specialists receive the original input", async () => {
  const read = fixture({ route: "capability", capability: "tasks" });
  assert.deepEqual(await read.plan(turn), { capability: "tasks" });
  for (const name of ["shop", "shell"]) {
    const bad = fixture({ route: "capability", capability: name });
    assert.match((await bad.plan(turn)).message, /couldn’t complete/);
    assert.equal(bad.passed.length, 0);
  }
  const delegate = fixture({ route: "specialist", answer: "send this" });
  await delegate.plan(turn);
  assert.equal(delegate.passed[0], turn);
});
test("busy, moved and escalated threads never receive a prompt", async () => {
  for (const state of [
    { projectId: "other" },
    { activeRunId: "run" },
    { runtimeMode: "full-access" },
    { pendingRequestCount: 1 },
    { archived: true },
  ]) {
    const { sent, plan } = fixture(null, state);
    await plan(turn);
    assert.equal(sent.length, 0);
  }
});
test("private client threads and explicit approvals stay out of T3", async () => {
  for (const input of [
    { message: "Show my iMessages" },
    { message: "Confirm send" },
    { socialId: "ticket", message: "Reply hello" },
  ]) {
    assert.equal(
      await privateTurn(input, {
        hermesRoute: () => null,
        promises: { command: () => null },
        runtime: { turn: () => assert.fail() },
      }),
      null,
    );
  }
});
test("T3 can draft for a recently named client but cannot invent a different contact", async () => {
  const history = [
    { role: "user", text: "Alex Smith" },
    { role: "assistant", text: "What about Alex?" },
  ];
  const input = {
    ...turn,
    message: "Send him a message asking if he wants a haircut",
    history,
  };
  const response = {
    route: "client_message",
    answer: "Hey Alex, do you want a haircut?",
    recipient: "Alex Smith",
    channel: "iMessage",
  };
  const result = await fixture(response).plan(input);
  assert.equal(result.clientDraft.target, "Alex Smith");
  assert.equal(result.clientDraft.body, response.answer);
  assert.equal(
    (await fixture({ ...response, recipient: "Someone Else" }).plan(input))
      .clientDraft,
    undefined,
  );
});
