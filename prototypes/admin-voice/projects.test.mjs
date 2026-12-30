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
  const result = await projectAnswer(
    "Where's my current project status?",
    null,
    root,
  );
  assert.equal(result.projects.length, 2);
  const [a, b] = result.projects;
  assert.equal(a.updates.length, 2);
  assert.match(a.updates[0].summary, /Second — Fixed/);
  assert.equal(a.next, "Review");
  assert.equal(b.updates.length, 0);
  assert.equal(b.next, "");
  assert.equal((await readProjects(root, "2025-01-01"))[0].next, "");
});
test("named status, selected project follow-ups, missing projects and fresh reads", async (t) => {
  const root = await fixture(t);
  const p = await projectAnswer("How's Atlas going?", null, root);
  assert.equal(p.projects.length, 1);
  const id = p.projects[0].id;
  assert.match(
    (await projectAnswer("What's next?", id, root)).message,
    /Review/,
  );
  assert.match(
    (await projectAnswer("Any blockers?", id, root)).message,
    /Waiting on feedback/,
  );
  await writeFile(join(root, "Projects", id), "# Atlas\n**Status:** Released");
  assert.match(
    (await projectAnswer("How's it going?", id, root)).message,
    /Released/,
  );
  assert.equal(
    (await projectAnswer("Show me project Missing", null, root)).projects
      .length,
    0,
  );
});
test("leave shop questions and commands on their existing routes", async (t) => {
  const root = await fixture(t);
  for (const q of [
    "Show my MexiCuts bookings",
    "Remember my project status",
    "Check my emails",
    "What's next?",
    "Schedule a project review",
    "Show me Atlas appointments",
  ])
    assert.equal(await projectAnswer(q, null, root), null);
});
