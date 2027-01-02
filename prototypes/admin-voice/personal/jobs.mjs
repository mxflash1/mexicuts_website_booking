import { randomUUID, createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  mkdir,
  readdir,
  readFile,
  writeFile,
  rename,
  realpath,
} from "node:fs/promises";
import { vault } from "./brain.mjs";
import { executeJob } from "./production.mjs";

const label = {
  code: "Jarvis source change",
  produce: "Private Reel production",
  execute: "Private project",
};
const finished = new Set(["ready", "blocked", "cancelled"]);
const valid = /^\d{13}-[a-f0-9-]{36}$/;
function publicJob(job) {
  const { id, title, state, stage, outputs, updated } = job;
  return {
    id,
    title,
    state,
    stage,
    outputs,
    updated,
    type: job.type,
    goal: job.message?.slice(0, 1000),
    activity: job.activity || [],
  };
}
export function jobPlan(job) {
  const message = job.title + " · " + job.stage;
  return {
    message,
    speech: message,
    job: publicJob(job),
    work: {
      title: job.title,
      text: job.stage,
      path: "Background work · " + job.state,
      files: [],
      list: job.outputs,
    },
  };
}
export function createQueue({
  folder = join(homedir(), ".local/share/jarvis/jobs"),
  root = vault,
  run = executeJob,
} = {}) {
  const jobs = new Map();
  let active, controller;
  const pending = new WeakMap();
  function save(job, patch = {}) {
    const op = (pending.get(job) || Promise.resolve())
      .catch(() => {})
      .then(() => persist(job, patch));
    pending.set(job, op);
    return op;
  }
  async function persist(job, patch = {}) {
    const next = { ...job, ...patch, updated: Date.now() };
    const event =
      patch.event || patch.stage || (!job.activity ? job.stage : null);
    delete next.event;
    if (event)
      next.activity = [
        ...(job.activity || []),
        { at: next.updated, text: event },
      ].slice(-60);
    const file = join(folder, job.id + ".json");
    await writeFile(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
    await rename(file + ".tmp", file);
    Object.assign(job, next);
  }
  async function drain() {
    if (active) return;
    const job = [...jobs.values()].find((j) => j.state === "queued");
    if (!job) return;
    active = job;
    controller = new AbortController();
    const { signal } = controller;
    try {
      await save(job, {
        state: "running",
        stage: "Gathering project files and references",
      });
      await run(job, {
        root,
        folder,
        signal,
        activity: (event) => save(job, { event }),
        checkpoint: async (render) => {
          if ([...jobs.values()].some(other => other !== job && other.render &&
              (other.render.hash === render.hash || (other.reel.slot !== job.reel.slot && other.render.script.trim() === render.script.trim()))))
            throw Object.assign(Error(), {publicReason: "Duplicate Reel. Retry for an original draft."});
          await save(job, {render});
        },
        progress: async (stage, output) => {
          signal.throwIfAborted();
          if (output && !job.outputs.some((x) => x.id === output.id))
            job.outputs.push(output);
          await save(job, { stage });
        },
      });
      if (!job.outputs.length) throw Error("No verified result was produced.");
      await save(job, {
        state: "ready",
        stage:
          job.type === "code"
            ? "Patch checked and saved for review. The live app is unchanged."
            : job.type === "produce"
              ? "Private drafts verified and saved to My Edits. Nothing was published."
              : "Finished and saved in your Second Brain.",
      });
    } catch (error) {
      await save(job, {
        state: signal.aborted ? "cancelled" : "blocked",
        stage: signal.aborted
          ? "Stopped. Completed work is saved."
          : job.stage +
            " — " +
            (error.publicReason ||
              "Couldn’t verify this step. Say ‘retry the job’ to continue."),
      });
    } finally {
      active = null;
      controller = null;
      setImmediate(drain);
    }
  }
  async function init() {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    if ((await realpath(folder)) !== folder) throw Error("Invalid job folder");
    for (const name of (await readdir(folder)).sort()) {
      if (!name.endsWith(".json") || !valid.test(name.slice(0, -5))) continue;
      const j = JSON.parse(await readFile(join(folder, name), "utf8"));
      if (j.id !== name.slice(0, -5)) continue;
      if (j.state === "running")
        await save(j, { state: "queued", stage: "Resuming after restart" });
      jobs.set(j.id, j);
    }
    if (jobs.size) setImmediate(drain);
  }
  function recent() {
    return [...jobs.values()]
      .sort((a, b) => b.updated - a.updated)
      .map(publicJob);
  }
  async function enqueue(input) {
    if (input.reel) {
      const prior = [...jobs.values()].find(j => j.reel?.slot === input.reel.slot &&
        j.reel.version === input.reel.version);
      if (prior) return jobPlan(prior);
    }
    if (!Object.hasOwn(label, input.type)) throw Error("Unsupported work");
    if (input.type === "produce" && ![1, 2, 3].includes(input.count))
      return {
        message:
          "I can make up to three private Reels per batch. Which three should I start with?",
      };
    const key = createHash("sha256")
      .update(
        JSON.stringify([
          input.type,
          input.message.trim().toLowerCase(),
          input.day,
          input.workId,
        ]),
      )
      .digest("hex");
    const duplicate = [...jobs.values()].find(
      (j) =>
        j.key === key &&
        (!finished.has(j.state) ||
          (j.state === "ready" && Date.now() - j.updated < 120000)),
    );
    if (duplicate) return jobPlan(duplicate);
    const id = Date.now() + "-" + randomUUID();
    const count =
      input.type === "produce" && [1, 2, 3].includes(input.count)
        ? input.count
        : 1;
    const ids = Array.from(
      { length: count },
      () => Date.now() + "-" + randomUUID(),
    );
    const job = {
      ...input,
      id,
      key,
      count,
      ids,
      title: label[input.type],
      state: "queued",
      stage: "Queued on the home server. You can keep talking.",
      outputs: [],
      updated: Date.now(),
    };
    jobs.set(id, job);
    try {
      await save(job);
    } catch (e) {
      jobs.delete(id);
      throw e;
    }
    const result = jobPlan(job);
    setImmediate(drain);
    return result;
  }
  async function control(action, id) {
    const job = jobs.get(id || recent()[0]?.id);
    if (!job) return { message: "No background job found." };
    if (action === "cancel" && !finished.has(job.state)) {
      if (job === active) {
        controller.abort();
        return { message: "Stopping " + job.title + "." };
      }
      await save(job, {
        state: "cancelled",
        stage: "Cancelled before starting.",
      });
    } else if (
      action === "retry" &&
      ["blocked", "cancelled"].includes(job.state)
    ) {
      await save(job, {
        state: "queued",
        stage: "Retrying with completed work preserved",
      });
      setImmediate(drain);
    }
    return jobPlan(job);
  }
  function context() {
    return recent()
      .slice(0, 5)
      .map((info) => ({
        id: info.id,
        title: info.title,
        state: info.state,
        stage: info.stage,
        outputs: info.outputs,
        task: jobs.get(info.id).request?.slice(0, 400),
      }));
  }
  return { init, enqueue, recent, control, context,
    weekly: () => [...jobs.values()].filter(j => j.reel),
    decide: (job, decision) => save(job, {decision}),
  };
}
