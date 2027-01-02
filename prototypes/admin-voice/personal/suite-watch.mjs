import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { nativeAlerts } from "./notify.mjs";
import { runAgent } from "./agent-client.mjs";
const root = join(homedir(), ".local/share/mexicuts-voice/personal");
function read(name) {
  try {
    return JSON.parse(fs.readFileSync(join(root, name), "utf8"));
  } catch {
    return null;
  }
}
export async function checkHealth(
  previous,
  failures,
  notify,
  now = Date.now(),
) {
  const state = {};
  for (const name of new Set(failures)) {
    const record = { ...previous[name], since: previous[name]?.since ?? now };
    state[name] = record;
  }
  const due = Object.keys(state).filter(
    (name) => !state[name].alerted && now - state[name].since >= 120000,
  );
  if (
    due.length &&
    (await notify(
      "Check " + due.join(", ") + ". Open MexiSuite to review connections.",
    ))
  ) {
    for (const name of due) state[name].alerted = true;
  }
  return state;
}
async function main() {
  const scan = read("social-inbox.json")?.lastScan;
  const issues =
    !scan || Date.now() - scan.at > 150000 ? ["Inbox sync"] : scan.offline;
  const now = Date.now(),
    service = read("state.json");
  if (
    !service?.paused &&
    (!service?.smsCheckedAt || now - service.smsCheckedAt > 210000)
  )
    issues.push("SMS checks");
  if (!read("iphone.json")?.suite?.alert) issues.push("iPhone registration");
  const local = new Date(now + 36000000),
    today = local.toISOString().slice(0, 10);
  if (
    !service?.paused &&
    local.getUTCHours() >= 10 &&
    (service?.daily !== today ||
      !read("briefs/" + today + ".json") ||
      service?.briefChecks?.[today]?.attempts > 1)
  )
    issues.push("Morning briefing");
  const check = async (name, fn) => {
    try {
      if (!(await fn())) issues.push(name);
    } catch {
      issues.push(name);
    }
  };
  await Promise.all([
    check("Assistant access", async () => {
      const config = read("t3-assistant.json");
      if (!config?.threadId || !config.projectId) return false;
      const { stdout } = await promisify(execFile)(
        join(homedir(), ".local/bin/t3"),
        ["thread", "show", config.threadId, "--messages", "0", "--json"],
        { timeout: 12000, maxBuffer: 2000000 },
      );
      const { thread } = JSON.parse(stdout);
      return (
        thread.threadId === config.threadId &&
        thread.projectId === config.projectId &&
        !thread.archived &&
        thread.runtimeMode === "approval-required"
      );
    }),
    check("Studio publishing connection", async () => {
      const res = await fetch("http://127.0.0.1:8787/api/studio/publishing", {
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json();
      return (
        res.ok && data.connected && data.workerRunning && !data.permissionError
      );
    }),
    check(
      "Studio",
      async () =>
        (
          await fetch("http://127.0.0.1:8787/api/studio/ideas", {
            signal: AbortSignal.timeout(6000),
          })
        ).ok,
    ),
    check(
      "Reels worker",
      async () =>
        (
          await Promise.race([
            runAgent({ reels: { action: "mode" } }),
            new Promise((resolve) =>
              setTimeout(() => resolve({}), 7000).unref(),
            ),
          ])
        ).enabled,
    ),
    check(
      "Admin gateway",
      async () =>
        (
          await fetch("http://127.0.0.1:8796/api/session", {
            signal: AbortSignal.timeout(6000),
          })
        ).ok,
    ),
  ]);
  if (
    local.getUTCDay() === 1 &&
    local.getUTCHours() >= 6 &&
    today >= "2027-01-11"
  ) {
    const jobs = join(homedir(), ".local/share/jarvis/jobs");
    const counts = {};
    for (const file of fs
      .readdirSync(jobs)
      .filter((f) => f.endsWith(".json"))) {
      try {
        const j = JSON.parse(fs.readFileSync(join(jobs, file), "utf8"));
        if (j.reel?.version === 1)
          counts[j.reel.slot] = (counts[j.reel.slot] || 0) + 1;
      } catch {}
    }
    const slots = [0, 2, 4].map((i) =>
      new Date(+local + i * 86400000).toISOString().slice(0, 10),
    );
    const evidence = Object.fromEntries(
      slots.map((slot) => [slot, counts[slot] || 0]),
    );
    fs.writeFileSync(
      join(root, "weekly-check-" + today + ".json"),
      JSON.stringify(evidence),
      { mode: 0o600 },
    );
    if (Object.values(evidence).some((n) => n !== 1))
      issues.push("Monday Reel slots (check existing schedules)");
  }
  const state = await checkHealth(
    read("watch.json") || {},
    issues,
    async (body) => {
      if (
        await nativeAlerts().post("alert", body, undefined, { suiteOnly: true })
      )
        return true;
      const { execFileSync } = await import("node:child_process");
      execFileSync("/usr/bin/osascript", [
        "-e",
        "on run argv",
        "-e",
        'display notification (item 1 of argv) with title "MexiSuite"',
        "-e",
        "end run",
        body,
      ]);
      return true;
    },
  );
  fs.writeFileSync(join(root, "watch.json.tmp"), JSON.stringify(state), {
    mode: 0o600,
  });
  fs.renameSync(join(root, "watch.json.tmp"), join(root, "watch.json"));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
