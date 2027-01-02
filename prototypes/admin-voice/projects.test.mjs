import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  writeFile,
  mkdir,
  symlink,
  rm,
  realpath,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectAnswer, readProjects } from "./personal/projects.mjs";

async function fixture(t) {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "jarvis-projects-")),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "Projects");
  await mkdir(join(folder, "Group"), { recursive: true });
  await writeFile(
    join(folder, "Group", "atlas.md"),
    "# Atlas\n**Status:** Testing\n## Session log\nNext step: Obsolete\n## Change log\n- 2026-01-01 — First\n### 2026-01-01 — Second\n\nFixed the layout.\nNext step: Review\nBlockers: Waiting on feedback\n- 2099-01-01 — Future",
  );
  await writeFile(join(folder, "orion.md"), "# Orion\n**Status:** Proposed");
  await symlink(join(folder, "orion.md"), join(folder, "alias.md"));
  await symlink(folder, join(folder, "repo"));
  return root;
}
test("project dashboard uses dated overviews, skips links, future work and historical tasks", async (t) => {
  const root = await fixture(t);
  const projects = await readProjects(root);
  assert.equal(projects.length, 2);
  const [a, b] = projects;
  assert.equal(a.updates.length, 2);
  assert.match(a.updates[0].summary, /Second — Fixed/);
  assert.equal(a.next, "Review");
  assert.equal(b.updates.length, 0);
  assert.equal(b.next, "");
  assert.equal((await readProjects(root, "2025-01-01"))[0].next, "");
});
const contextOf = (prompt) => JSON.parse(prompt.split("\n").at(-1));
test("natural corrections reach Astra intact, with history and current project evidence", async (t) => {
  const root = await fixture(t);
  const question = "I meant can you tell me which projects I'm working on.";
  const history = [{ role: "assistant", text: "Which project do you mean?" }];
  let input;
  const result = await projectAnswer(question, "orion.md", {
    root,
    history,
    visible: ["orion.md", "Group/atlas.md", "../foo"],
    ask: async (prompt) => {
      input = contextOf(prompt);
      return {
        mode: "answer",
        message: "You’re testing Atlas.",
        ids: [0, 0, 50, -1, "1"],
        actionId: "unsafe",
      };
    },
  });
  assert.equal(input.question, question);
  assert.deepEqual(input.history, history);
  assert.equal(input.selected, 1);
  assert.deepEqual(input.visible, [1, 0]);
  assert.equal(input.projects.length, 2);
  assert.equal(input.projects[0].next, "Review");
  assert.equal(input.projects[0].blockers, "Waiting on feedback");
  assert.doesNotMatch(JSON.stringify(input), /Future|Obsolete/);
  assert.equal(result.message, "You’re testing Atlas.");
  assert.deepEqual(
    result.projects.map((x) => x.title),
    ["Atlas"],
  );
  assert.equal(result.actionId, undefined);
});
test("named questions, progress and follow-ups always use fresh records and model answers", async (t) => {
  const root = await fixture(t);
  const questions = [
    "How's Atlas going?",
    "What's next?",
    "Any blockers?",
    "When was this project last updated?",
    "How's my pen project going?",
    "How is my Maxi Study project going?",
    "What about my build lock project?",
    "Orion",
  ];
  for (const question of questions) {
    await writeFile(
      join(root, "Projects", "orion.md"),
      "# Orion\n**Status:** Released",
    );
    const result = await projectAnswer(question, "Group/atlas.md", {
      root,
      ask: async (prompt) => {
        const data = contextOf(prompt);
        assert.equal(data.projects[1].status, "Released");
        assert.equal(data.selected, 0);
        assert.equal(data.question, question);
        return {
          mode: "answer",
          message: "Specific answer for " + question,
          ids: [1],
        };
      },
    });
    assert.equal(result.message, "Specific answer for " + question);
    assert.equal(result.projects[0].title, "Orion");
  }
});
test("deeper note requests are bounded and cannot read arbitrary files", async (t) => {
  const root = await fixture(t);
  const calls = [];
  const result = await projectAnswer("What did I fix?", null, {
    root,
    ask: async (prompt) => {
      const data = contextOf(prompt);
      calls.push(data);
      if (!data.details)
        return { mode: "detail", ids: [0, "../../secret", 555], message: "" };
      return { mode: "answer", ids: [0], message: "You fixed the layout." };
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].details.length, 1);
  assert.match(calls[1].details[0].excerpts, /Fixed the layout/);
  assert.doesNotMatch(calls[1].details[0].excerpts, /Future|Obsolete/);
  assert.equal(result.message, "You fixed the layout.");
  assert.equal(result.projects[0].details, undefined);
});
test("clarifications, full lists and unrelated requests respect Astra routing", async (t) => {
  const root = await fixture(t);
  for (const [mode, n] of [
    ["clarify", 0],
    ["all", 2],
    ["other", null],
  ]) {
    const result = await projectAnswer("Can you go through those?", null, {
      root,
      ask: async () => ({ mode, ids: [], message: "Astra response" }),
    });
    assert.equal(result?.projects.length ?? null, n);
  }
});
test("operational commands stay separate and outages do not pretend to be answers", async (t) => {
  const root = await fixture(t);
  const ask = async () => {
    throw Error("unavailable");
  };
  for (const q of [
    "Show my MexiCuts bookings",
    "Remember my project status",
    "Check my emails",
    "Schedule a project review",
    "What's my next booking?",
  ])
    assert.equal(await projectAnswer(q, null, { root, ask }), null);
  const error = await projectAnswer("Which projects am I working on?", null, {
    root,
    ask,
  });
  assert.match(error.message, /Astra/);
  assert.deepEqual(error.projects, []);
});
