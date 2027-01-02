import { readdir, readFile, writeFile, rename, lstat } from "node:fs/promises";
import { join, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { recentHistory, conversationRoute } from "./work-intent.js";

const installed = dirname(fileURLToPath(import.meta.url));
const id = /^[a-z][a-z0-9_]{1,46}$/;
const bounded = (value, limit) => {
  const data = JSON.stringify(value);
  if (!data) throw Error("Missing observation");
  return data.length <= limit
    ? value
    : { partial: true, excerpt: data.slice(0, limit) };
};
async function observe(fn, ms, limit) {
  const controller = new AbortController();
  let timer;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => fn(controller.signal)),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(Error("timeout"));
        }, ms);
      }),
    ]);
    if (result == null) throw Error("No result");
    return { ok: true, value: bounded(result, limit) };
  } catch {
    return {
      ok: false,
      reason: controller.signal.aborted ? "timed out" : "unavailable",
    };
  } finally {
    clearTimeout(timer);
  }
}

// Only approved, installed source modules are loaded. Job output, notes, HTTP
// input and model text never supply module paths, handlers or permissions.
export async function discover(directory = installed) {
  const tools = new Map(),
    unavailable = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort(
    (a, b) => a.name.localeCompare(b.name),
  )) {
    if (
      !entry.isFile() ||
      !/^[a-z][a-z0-9-]*\.capability\.mjs$/.test(entry.name)
    )
      continue;
    const path = join(directory, entry.name);
    try {
      const st = await lstat(path);
      if (!st.isFile() || st.nlink !== 1 || st.mode & 0o002) throw Error();
      const { default: entries } = await import(pathToFileURL(path).href);
      if (!Array.isArray(entries) || !entries.length) throw Error();
      const names = new Set();
      for (const t of entries) {
        if (
          typeof t.name !== "string" ||
          !id.test(t.name) ||
          names.has(t.name) ||
          tools.has(t.name) ||
          typeof t.description !== "string" ||
          !t.description.trim() ||
          t.description.length > 350 ||
          (t.status !== undefined && typeof t.status !== "function") ||
          !["read", "preview", "view"].includes(t.permission) ||
          (t.prepare !== undefined &&
            (t.permission !== "preview" ||
              typeof t.prepare !== "function" ||
              t.route !== undefined)) ||
          (t.permission === "read"
            ? typeof t.read !== "function" || t.route !== undefined
            : (!t.prepare &&
                ![
                  "specialist",
                  "review",
                  "projects",
                  "brief",
                  "calendar",
                  "reels",
                ].includes(t.route)) ||
              t.read !== undefined)
        )
          throw Error();
        names.add(t.name);
      }
      for (const t of entries) tools.set(t.name, Object.freeze({ ...t }));
    } catch {
      unavailable.push(entry.name);
    }
  }
  return { tools, unavailable };
}

// No transcripts, model output, customer data, credentials or action payloads.
export function activityStore(file) {
  let chain = Promise.resolve();
  async function recent() {
    try {
      const state = JSON.parse(await readFile(file, "utf8"));
      return state
        .filter(
          (x) =>
            x &&
            id.test(x.tool) &&
            [
              "checked",
              "unavailable",
              "queued",
              "saved",
              "preview",
              "delegated",
              "answered",
              "failed",
              "applied",
            ].includes(x.outcome) &&
            Number.isFinite(x.at),
        )
        .slice(-64)
        .map(({ tool, outcome, at }) => ({ tool, outcome, at }));
    } catch {
      return [];
    }
  }
  return {
    recent,
    record(tool, outcome) {
      chain = chain
        .then(async () => {
          if (typeof tool !== "string" || !id.test(tool)) return;
          const rows = await recent();
          const tmp = file + "." + randomUUID();
          await writeFile(
            tmp,
            JSON.stringify([
              ...rows.slice(-63),
              { tool, outcome, at: Date.now() },
            ]),
            { flag: "wx", mode: 0o600 },
          );
          await rename(tmp, file);
        })
        .catch(() => console.warn("Jarvis activity history unavailable"));
      return chain;
    },
  };
}

export function createRuntime({
  registry,
  services,
  activity,
  runAgent,
  timeout = 12000,
}) {
  const { tools, unavailable } = registry;
  const record = (tool, outcome) => activity?.record(tool, outcome);
  async function snapshot() {
    const catalog = await Promise.all(
      [...tools.values()].map(async (t) => {
        const row = {
          name: t.name,
          description: t.description,
          permission: t.permission,
          confirmedPreview: !!t.prepare,
        };
        if (t.status)
          row.status = await observe(
            (signal) => t.status(services, signal),
            2000,
            800,
          );
        return row;
      }),
    );
    if (JSON.stringify(catalog).length > 16000)
      throw Error("The installed tool catalogue exceeds the worker limit.");
    return {
      catalog,
      unavailable,
      activity: ((await activity?.recent()) || []).slice(-8),
    };
  }
  async function turn(input, { signal } = {}) {
    const history = recentHistory(input.history);
    const state = await snapshot();
    const recall = conversationRoute(input.message, history) === "recall";
    const observations = [];
    const inspected = new Set();
    const request = {
      message: input.message,
      history,
      recall,
      project:
        typeof input.project === "string"
          ? input.project.slice(0, 400)
          : undefined,
      workId:
        typeof input.workId === "string"
          ? input.workId.slice(0, 100)
          : undefined,
      previousTopic:
        typeof input.previousTopic === "string"
          ? input.previousTopic.slice(0, 64)
          : undefined,
    };
    for (let step = 0; step <= 3; step++) {
      signal?.throwIfAborted();
      const runtime = { ...state, observations, remaining: 3 - step };
      if (
        JSON.stringify({ turn: { ...request, runtime }, force: true }).length >
        49000
      )
        throw Error(
          "The tool response was too large to verify. Please narrow the request.",
        );
      const plan = await runAgent({ ...request, runtime }, true).catch(
        async (error) => {
          await record("private_worker", "failed");
          throw error;
        },
      );
      signal?.throwIfAborted();
      if (!plan?.capability) {
        if (!plan) return { route: "specialist" };
        const { usedTool, ...result } = plan;
        if (
          result.job?.id &&
          ["code", "produce", "execute"].includes(usedTool)
        ) {
          const verified = await runAgent({ jobId: result.job.id }).catch(
            () => null,
          );
          if (verified?.job?.id !== result.job.id) {
            await record(usedTool, "unavailable");
            return {
              plan: {
                message:
                  "I couldn't verify the queued job. Check Work before retrying.",
              },
            };
          }
          Object.assign(result, verified);
        }
        const outcome = result.job
          ? ["queued", "running"].includes(result.job.state)
            ? "queued"
            : "checked"
          : result.metricoolProposal || result.instagramProposal
            ? "preview"
            : result.work &&
                ["create", "remember", "revise", "pin", "cut"].includes(
                  usedTool,
                )
              ? "saved"
              : "answered";
        await record(usedTool || "assistant", outcome);
        return { plan: result };
      }
      const t = tools.get(plan.capability);
      if (!t || inspected.has(t.name))
        throw Error("Invalid or repeated Jarvis tool.");
      if (
        (recall || (inspected.size && !t.prepare)) &&
        !["read", "view"].includes(t.permission)
      )
        throw Error("A read-only request cannot authorize this action.");
      if (t.prepare) {
        // No generated command, target, observed content or approval is ever
        // forwarded to a mutation. The adapter binds the original request.
        const preview = await t.prepare(services, {
          message: request.message,
          signal,
        });
        if (
          !preview?.message ||
          !preview.confirmLabel ||
          typeof preview.apply !== "function" ||
          typeof preview.verify !== "function"
        )
          throw Error("Incomplete change preview.");
        await record(t.name, "preview");
        return {
          proposal: {
            message: preview.message,
            confirmLabel: preview.confirmLabel,
            run: async () => {
              try {
                const receipt = await preview.apply();
                const verified = await preview.verify(receipt);
                if (
                  verified?.ok !== true ||
                  typeof verified.message !== "string" ||
                  !verified.message.trim()
                )
                  throw Error("Unverified change");
                await record(t.name, "applied");
                return verified.message;
              } catch {
                await record(t.name, "failed");
                throw Error(
                  "The result could not be verified. Check the current state before retrying.",
                );
              }
            },
          },
        };
      }
      if (t.permission !== "read") {
        await record(t.name, "delegated");
        return { route: t.route, tool: t.name };
      }
      if (step === 3) throw Error("Jarvis inspection limit reached.");
      inspected.add(t.name);
      const result = await observe((s) => t.read(services, s), timeout, 3600);
      await record(t.name, result.ok ? "checked" : "unavailable");
      observations.push({ name: t.name, ...result });
    }
  }
  return { turn, snapshot, record };
}
