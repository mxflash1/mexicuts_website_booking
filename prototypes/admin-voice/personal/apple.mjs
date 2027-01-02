import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";
import { mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { brisbaneDate } from "../model.mjs";
const base = join(homedir(), ".local/share/mexicuts-voice");
import { airCommand } from "./air.mjs";
export async function apple(request) {
  if (fileURLToPath(import.meta.url).startsWith(join(base, "app/"))) {
    const response = await airCommand({ op: "apple", value: request });
    if (response.result?.error) throw Error(response.result.error);
    if (!response.result) throw Error("Apple did not respond. Check your Mac.");
    return response.result;
  }
  const id = randomUUID(),
    folder = join(base, "apple", id);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    await writeFile(join(folder, "request.json"), JSON.stringify(request), {
      mode: 0o600,
      flag: "wx",
    });
    await promisify(execFile)(
      "/usr/bin/open",
      ["-n", "-W", "-g", join(base, "Jarvis Apple.app"), "--args", id],
      { timeout: request.op === "authorize" ? 300000 : 15000 },
    );
    const result = JSON.parse(
      await readFile(join(folder, "result.json"), "utf8"),
    );
    if (result.error) throw Error(result.error);
    return result;
  } catch (e) {
    if (e.code || e.killed || e instanceof SyntaxError)
      throw Error(
        "Jarvis Apple didn’t respond. Check Calendar or Reminders before retrying.",
      );
    throw e;
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}
export function instant(day, time = "00:00") {
  const d = new Date(day + "T" + time + ":00+10:00");
  if (
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    !Number.isFinite(+d) ||
    brisbaneDate(d) !== day
  )
    throw Error("Give a valid Brisbane date and time.");
  return d.toISOString().replace(".000Z", "Z");
}
export function readDay(day = brisbaneDate(), days = 1, call = apple) {
  const start = instant(day);
  if (!Number.isInteger(days) || days < 1 || days > 31)
    throw Error("Choose between 1 and 31 days.");
  return call({
    op: "read",
    start,
    end: new Date(Date.parse(start) + days * 86400000)
      .toISOString()
      .replace(".000Z", "Z"),
  });
}
export async function appleBrief(now = new Date(), call = apple) {
  const today = brisbaneDate(now);
  const a = await readDay(today, 1, call);
  const events = a.eventList?.filter(
    (e) =>
      e.allDay === "yes" ||
      Date.parse(e.end.replace(" ", "T") + ":00+10:00") > +now,
  );
  const reminders = a.reminderList
    ?.filter((r) => r.due && r.due.slice(0, 10) <= today)
    .sort((a, b) => a.due.localeCompare(b.due));
  return [
    events?.length
      ? "Calendar: " +
        events
          .slice(0, 4)
          .map(
            (e) =>
              (e.allDay === "yes" ? "All day" : e.start.slice(11)) +
              " " +
              e.title,
          )
          .join(", ")
      : "",
    reminders?.length
      ? "Due or overdue: " +
        reminders
          .slice(0, 4)
          .map((r) => r.title)
          .join(", ")
      : "",
  ]
    .filter(Boolean)
    .join(". ");
}
