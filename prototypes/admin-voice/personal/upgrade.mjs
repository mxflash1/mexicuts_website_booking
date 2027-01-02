import {
  readFile,
  writeFile,
  rename,
  lstat,
  realpath,
  mkdtemp,
  rm,
  readdir,
  unlink,
} from "node:fs/promises";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { runAgent } from "./agent-client.mjs";
const exec = promisify(execFile),
  home = homedir(),
  base = join(home, ".local/share/jarvis"),
  jobs = join(base, "jobs");
const locations = {
  source: join(
    home,
    "Desktop/Coding/mexicuts_website_booking-main/prototypes/admin-voice",
  ),
  worker: join(base, "app"),
  gateway: join(home, ".local/share/mexicuts-voice/app"),
};
const self = fileURLToPath(import.meta.url);
const valid = (id) =>
  typeof id === "string" && /^\d{13}-[a-f0-9-]{36}$/.test(id);
const hash = (data) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
function fail(message) {
  throw Object.assign(Error(message), { publicReason: message });
}
async function read(path) {
  if ((await realpath(dirname(path))) !== dirname(path))
    fail("Linked folder. Installation stopped.");
  const s = await lstat(path).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (!s) return null;
  if (!s.isFile() || s.nlink !== 1 || s.size > 12000000)
    fail("Unexpected file. Installation stopped.");
  return readFile(path, "utf8");
}
async function replace(path, text) {
  if (text === null) return unlink(path);
  const tmp = path + "." + randomUUID();
  const mode = (await lstat(path).catch(() => null))?.mode ?? 0o600;
  await writeFile(tmp, text, { flag: "wx", mode: mode & 0o777 });
  await rename(tmp, path);
}
export async function prepare(changes, dir, roots = locations) {
  const tmp = await mkdtemp(join(dir, "review-"));
  let diff = "",
    files = [],
    native = [],
    targets = [],
    seen = new Set();
  try {
    for (const { name, before, after } of changes) {
      if (
        !/^(?:(?:personal|mac|ios\/Jarvis)\/)?[\w-][\w.-]*\.(?:mjs|js|cjs|html|css|py|sh|swift)$/.test(
          name,
        ) ||
        seen.has(name) ||
        typeof after !== "string" ||
        after.includes("\0")
      )
        fail("Unexpected source path or content.");
      seen.add(name);
      if (
        name.endsWith(".swift") ||
        name.startsWith("ios/") ||
        (name.startsWith("mac/") && name !== "mac/install-agent.sh")
      ) {
        native.push(name);
        continue;
      }
      const current = await read(join(roots.source, name));
      if (current === after) continue;
      const old = join(tmp, "old"),
        next = join(tmp, "next"),
        original = join(tmp, "base");
      await writeFile(old, current ?? "");
      await writeFile(next, after);
      let result = after;
      if (current !== before) {
        if (current === null || before === null)
          fail("File changed since drafting. Rebuild " + name + ".");
        await writeFile(original, before);
        try {
          result = (
            await exec("/usr/bin/git", [
              "merge-file",
              "-p",
              old,
              original,
              next,
            ])
          ).stdout;
        } catch {
          fail("Overlapping edits in " + name + ". Rebuild before approving.");
        }
        await writeFile(next, result);
      }
      if (/\.(m?js|cjs)$/.test(name)) {
        const file = join(
          tmp,
          "check" + (name.endsWith(".cjs") ? ".cjs" : ".mjs"),
        );
        await writeFile(file, result);
        await exec(process.execPath, ["--check", file]).catch(() =>
          fail("Syntax check failed for " + name),
        );
      }
      try {
        await exec("/usr/bin/diff", [
          "-u",
          "-L",
          current === null ? "/dev/null" : "a/" + name,
          "-L",
          "b/" + name,
          current === null ? "/dev/null" : old,
          next,
        ]);
      } catch (e) {
        if (e.code !== 1 || !e.stdout.startsWith("--- ")) throw e;
        diff += e.stdout;
      }
      files.push(name);
      targets.push({ path: join(roots.source, name), current, result });
      for (const key of ["gateway", "worker"]) {
        if (name.startsWith("mac/") || /\.test\.(m?js|cjs)$/.test(name))
          continue;
        const path = join(roots[key], name),
          live = await read(path);
        if (
          live === null &&
          !(
            current === null &&
            name.startsWith("personal/") &&
            (key === "gateway" || /\.(mjs|js|py)$/.test(name))
          )
        )
          continue;
        if (live !== current && live !== result)
          fail(
            "Installed copy differs for " +
              name +
              ". Rebuild after reconciling it.",
          );
        if (live !== result) targets.push({ path, current: live, result });
      }
    }
    if (!files.length && native.length)
      fail(
        "This update requires a signed native app build. No service changes to install.",
      );
    if (!files.length || diff.length > 200000)
      fail("No new reviewable change.");
    if (targets.length === files.length)
      fail("This patch has no installable Jarvis service changes.");
    return { files, native, diff, targets, digest: hash([targets, native]) };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
export async function applyUpdate(plan, digest, dir, restart, progress) {
  if (digest !== plan.digest) fail("The update changed. Review it again.");
  const written = [];
  await writeFile(
    join(dir, "backup-" + randomUUID() + ".json"),
    JSON.stringify(plan.targets),
    { flag: "wx", mode: 0o600 },
  );
  try {
    for (const t of plan.targets) {
      if ((await read(t.path)) !== t.current)
        fail("A file changed during installation.");
      await replace(t.path, t.result);
      written.push(t);
    }
    await progress("Restarting Jarvis and checking both services");
    await restart();
    for (const t of written)
      if ((await read(t.path)) !== t.result)
        fail("Installed file verification failed.");
  } catch {
    await progress("Restoring the previous version");
    for (const t of written.reverse()) {
      if ((await read(t.path)) !== t.result)
        fail("Another edit prevented rollback. Check the backup.");
      await replace(t.path, t.current);
    }
    if (written.length) await restart(true);
    fail("Update failed. The previous version is restored.");
  }
}
async function restart() {
  for (const label of ["au.jarvis.personal-agent", "com.mexicuts.voice-helper"])
    await exec(
      "/bin/launchctl",
      ["kickstart", "-k", "gui/" + process.getuid() + "/" + label],
      { timeout: 15000 },
    );
  for (let i = 0; i < 25; i++) {
    await wait(1000);
    try {
      const r = await fetch("http://127.0.0.1:8796/api/session", {
        signal: AbortSignal.timeout(2000),
      });
      if (
        (await r.json()).csrf &&
        Array.isArray(
          (
            await Promise.race([
              runAgent({ jobs: true }),
              wait(2500).then(() => ({})),
            ])
          ).jobs,
        )
      )
        return;
    } catch {}
  }
  fail("Health check failed.");
}
export function draftSettings(changes, weekly = false) {
  const service = changes.find((c) => c.name === "personal/agent-service.mjs");
  const marker = "const weeklyDrafts = false;";
  const supportsWeekly =
    !!service?.after.includes(marker) &&
    changes.some((c) => c.name === "personal/reel-review.mjs");
  if (weekly && !supportsWeekly)
    fail("This update has no weekly draft option.");
  if (weekly)
    service.after = service.after.replace(marker, "const weeklyDrafts = true;");
  return { supportsWeekly, weekly };
}
async function candidate(id, weekly = false) {
  if (!valid(id)) fail("Unknown job.");
  const dir = join(jobs, id);
  const job = JSON.parse(await read(dir + ".json"));
  if (job?.id !== id || job.type !== "code" || job.state !== "ready")
    fail("Only a completed code job can be installed.");
  const data = JSON.parse(await read(join(dir, "candidate.json")));
  if (!data) fail("This older patch needs a new build.");
  const settings = draftSettings(data.changes, weekly);
  return {
    ...(await prepare(data.changes, dir)),
    ...settings,
    report: data.report,
    dir,
  };
}
const approvals = new Map();
export async function upgrade({
  jobId: id,
  action,
  token,
  digest,
  weekly = false,
}) {
  if (!valid(id)) fail("Unknown job.");
  const dir = join(jobs, id),
    file = join(dir, "install.json");
  if (typeof weekly !== "boolean") fail("Invalid weekly setting.");
  const state = JSON.parse(await read(file));
  if (action === "status") return state || { state: "pending" };
  if (state?.state === "installed" || state?.state === "installing")
    fail("This update is already installed or in progress.");
  if (action === "review") {
    const plan = await candidate(id, weekly);
    const token = randomUUID();
    approvals.set(id, {
      token,
      digest: plan.digest,
      expires: Date.now() + 600000,
    });
    return {
      token,
      supportsWeekly: plan.supportsWeekly,
      weekly,
      digest: plan.digest,
      files: plan.files,
      native: plan.native,
      diff: plan.diff,
      report: plan.report,
    };
  }
  const grant = approvals.get(id);
  if (
    action !== "approve-install" ||
    !grant ||
    grant.expires < Date.now() ||
    grant.token !== token ||
    grant.digest !== digest
  )
    fail("Review this update before approving installation.");
  approvals.delete(id);
  const plan = await candidate(id, weekly);
  if (plan.digest !== digest) fail("The update changed. Review it again.");
  const lock = join(base, "install.lock");
  await writeFile(lock, id, { flag: "wx", mode: 0o600 }).catch(() =>
    fail("Another installation is in progress."),
  );
  try {
    const queued = {
      state: "installing",
      message: "Approved · preparing backup",
      at: Date.now(),
    };
    await replace(file, JSON.stringify(queued));
    await exec("/bin/launchctl", [
      "submit",
      "-l",
      "au.jarvis.update." + randomUUID(),
      "--",
      process.execPath,
      self,
      id,
      digest,
      weekly ? "weekly" : "manual",
    ]);
    return queued;
  } catch (e) {
    await unlink(lock);
    await replace(
      file,
      JSON.stringify({
        state: "failed",
        message: "Installer could not start.",
      }),
    );
    throw e;
  }
}
async function install(id, digest, weekly = false) {
  const lock = join(base, "install.lock");
  if (!valid(id) || (await read(lock)) !== id) return;
  const status = (message, state = "installing") =>
    replace(
      join(jobs, id, "install.json"),
      JSON.stringify({ state, message, at: Date.now() }),
    );
  try {
    await wait(800);
    const plan = await candidate(id, weekly);
    for (const name of await readdir(jobs)) {
      if (
        name.endsWith(".json") &&
        valid(name.slice(0, -5)) &&
        ["queued", "running"].includes(
          JSON.parse(await read(join(jobs, name))).state,
        )
      )
        fail("Background work is active. Review again after it finishes.");
    }
    await applyUpdate(
      plan,
      digest,
      plan.dir,
      async (rollback = false) => {
        await restart();
        if (!rollback && plan.supportsWeekly) {
          const mode = await runAgent({ reels: { action: "mode" } });
          if (mode?.enabled !== weekly)
            fail("Weekly draft mode did not match the approved setting.");
        }
      },
      status,
    );
    await status(
      weekly
        ? "Installed and verified. Monday draft preparation is on. Reload Jarvis."
        : "Installed and verified. Reload Jarvis to use the update.",
      "installed",
    );
  } catch (e) {
    await status(
      e.publicReason ||
        "Installation interrupted. Check service health and the backup.",
      "failed",
    );
  } finally {
    await unlink(lock);
  }
}
if (process.argv[1] === self) {
  process.umask(0o077);
  await install(process.argv[2], process.argv[3], process.argv[4] === "weekly");
}
