import { commitments } from "./commitments.mjs";
import {
  mkdir,
  readFile,
  writeFile,
  rename,
  readdir,
  unlink,
} from "node:fs/promises";
import { join } from "node:path";
import { dailyFocus } from "./brief-intent.js";
import { brisbaneDate } from "../model.mjs";
export { briefRequest } from "./brief-intent.js";

// Keep one private snapshot per Brisbane day. Reuse slow inbox work between refreshes.
export function dailyStore({
  folder,
  load,
  mail,
  now = () => new Date(),
  promises = commitments,
}) {
  let current,
    working,
    checking,
    retryMail = 0;
  async function save(record) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const filename = join(folder, record.day + ".json");
    await writeFile(filename + ".tmp", JSON.stringify(record), { mode: 0o600 });
    await rename(filename + ".tmp", filename);
    current = record;
    const oldest = brisbaneDate(new Date(+now() - 7 * 86400000));
    for (const f of await readdir(folder))
      if (/^\d{4}-\d\d-\d\d\.json$/.test(f) && f.slice(0, 10) < oldest)
        await unlink(join(folder, f)).catch(() => {});
  }
  async function compile(force) {
    const day = brisbaneDate(now());
    if (current?.day !== day)
      current = await readFile(join(folder, day + ".json"), "utf8")
        .then(JSON.parse)
        .catch(() => null);
    if (
      !force &&
      current?.day === day &&
      +now() - Date.parse(current.compiledAt) < 15 * 60000
    )
      return current;
    const live = await load();
    if (day !== brisbaneDate(now()) || live.day !== day)
      throw Error("Refresh for the new day.");
    const record = {
      ...live,
      compiledAt: now().toISOString(),
      mail: current?.mail,
      mailAt: current?.mailAt,
    };
    await save(record);
    return record;
  }
  function get(force = false) {
    if (!working)
      working = compile(force).finally(() => {
        working = null;
      });
    return working;
  }
  async function tick() {
    const hour = Number(
      new Intl.DateTimeFormat("en-AU", {
        timeZone: "Australia/Brisbane",
        hour: "2-digit",
        hourCycle: "h23",
      }).format(now()),
    );
    if (hour < 5) return;
    const record = await get();
    if (!mail || checking || record.mailAt || +now() < retryMail) return;
    checking = true;
    try {
      const summary = await mail();
      retryMail = 0;
      if (working) await working;
      if (current?.day !== record.day || record.day !== brisbaneDate(now()))
        return;
      working = save({ ...current, mail: summary, mailAt: now().toISOString() })
        .then(() => current)
        .finally(() => {
          working = null;
        });
      await working;
    } catch (error) {
      retryMail = +now() + 3600000;
      throw error;
    } finally {
      checking = false;
    }
  }
  // Read promises after the cache so a completion is reflected immediately.
  async function withCommitments(force) {
    const record = await get(force);
    try {
      return { ...record, followUps: promises.due(record.day) };
    } catch {
      return { ...record, followUps: null };
    }
  }
  return { get: withCommitments, tick };
}
export function briefText(record) {
  const focus = dailyFocus(record);
  return [
    record.reviews?.length
      ? "Ready for review — " +
        record.reviews.map((r) => r.title).join(", ") +
        "."
      : "",
    record.brief,
    record.gap,
    record.agenda,
    focus.priority,
    focus.remaining,
    focus.clients,
    ...focus.projects,
    record.studio?.length
      ? "Studio jobs: " + record.studio.join(", ") + "."
      : record.studio
        ? "No Studio jobs."
        : "Studio jobs unavailable.",
    record.mail,
    record.social,
  ]
    .filter(Boolean)
    .join("\n");
}
