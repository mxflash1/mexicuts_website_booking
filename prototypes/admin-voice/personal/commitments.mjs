import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
  renameSync,
  lstatSync,
} from "node:fs";
import { homedir } from "node:os";
import { brisbaneDate } from "../model.mjs";

const datePattern =
  /^(today|tomorrow|\d{4}-\d\d-\d\d|(?:next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))$/i;
function resolveDate(value, day) {
  const when = value.toLowerCase();
  if (!datePattern.test(when)) return;
  if (/^\d/.test(when)) {
    const date = new Date(when);
    return Number.isFinite(+date) && date.toISOString().startsWith(when)
      ? when
      : undefined;
  }
  const date = new Date(day);
  const weekday = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ].indexOf(when.replace(/^next /, ""));
  const delta =
    when === "today"
      ? 0
      : when === "tomorrow"
        ? 1
        : (weekday - date.getUTCDay() + 7) % 7 || 7;
  return new Date(+date + delta * 86400000).toISOString().slice(0, 10);
}
const key = (s) => s.trim().toLowerCase().replace(/\s+/g, " ");
const help =
  "Try “Track a commitment to call Sam by Friday”, “Show my commitments”, “Defer commitment call Sam to tomorrow” or “Complete commitment call Sam”.";
const describe = (row, day) =>
  (row.done
    ? "Completed " + row.done
    : row.due < day
      ? "Overdue since " + row.due
      : row.due === day
        ? "Due today"
        : "Due " + row.due) +
  " · " +
  row.text;

// One readable note per promise. Only replace owned fields and append history.
// The gateway is the sole writer. Keep read/check/rename in one event-loop turn.
export function commitmentStore(root) {
  const notes = join(root, "Notes"),
    folder = join(notes, "Jarvis Commitments");
  function read() {
    if (realpathSync(notes) !== notes) throw Error("Check the Notes folder.");
    if (!readdirSync(notes).includes("Jarvis Commitments")) return [];
    if (realpathSync(folder) !== folder)
      throw Error("Check the commitments folder.");
    return readdirSync(folder)
      .filter((name) => /^[a-f0-9-]{36}\.md$/.test(name))
      .map((name) => {
        const file = join(folder, name);
        if (!lstatSync(file).isFile())
          throw Error("Check the commitment note.");
        const raw = readFileSync(file, "utf8");
        const fields = raw.match(
          /^---\ntags: \[personal\]\ndue: (\d{4}-\d\d-\d\d)\ncompleted: (open|\d{4}-\d\d-\d\d)\n---\n# (.+)\n/,
        );
        if (
          !fields ||
          !resolveDate(fields[1]) ||
          (fields[2] !== "open" && !resolveDate(fields[2]))
        )
          throw Error("Check the commitment note format.");
        return {
          file,
          raw,
          due: fields[1],
          done: fields[2] === "open" ? null : fields[2],
          text: fields[3],
        };
      })
      .sort(
        (a, b) => a.due.localeCompare(b.due) || a.text.localeCompare(b.text),
      );
  }
  function due(day) {
    return read()
      .filter((r) => !r.done && r.due <= day)
      .map((r) => describe(r, day));
  }
  function command(input, day = brisbaneDate()) {
    const q = input.message
      .trim()
      .replace(/^(?:hey )?jarvis[, ]+/i, "")
      .replace(/^(?:please |(?:can|could) you (?:please )?)/i, "")
      .replace(/[.!?]+$/, "")
      .trim();
    const list = q.match(
      /^(?:(?:show|list|read)(?: me)?|what are) (?:my )?(?:(open|completed|all|overdue) )?commitments(?: (due )?today)?$/i,
    );
    const add = q.match(
      /^(?:(?:track|add|record|save) (?:a |my )?commitment(?: to|:)?|i (?:promised?|commit) to) (.+) (?:by|on|due) (.+)$/i,
    );
    const defer = q.match(
      /^(?:defer|move|postpone) (?:my )?commitment:? (.+) (?:to|until) (.+)$/i,
    );
    const finish =
      q.match(/^(?:complete|close|finish) (?:my )?commitment:? (.+)$/i) ||
      q.match(/^mark (?:my )?commitment (.+) (?:as )?done$/i);
    if (!list && !add && !defer && !finish)
      return /^(?:(?:track|add|record|save|defer|move|postpone|complete|finish|close) (?:a |my )?commitment\b|i (?:promised?|commit) to\b|commitments? help$)/i.test(
        q,
      )
        ? help
        : null;
    const rows = read();
    if (list) {
      const scope = list[1]?.toLowerCase();
      const found = rows.filter(
        (r) =>
          (!/ today$/i.test(q) || r.due === day) &&
          (scope === "all" ||
            (scope === "completed"
              ? r.done
              : !r.done && (scope !== "overdue" || r.due < day))),
      );
      return found.length
        ? found.map((r) => describe(r, day)).join("\n")
        : "No matching commitments.";
    }
    const text = (add || defer || finish)[1].trim();
    if (!text || text.length > 180 || /[\n\r\x00-\x1f]/.test(input.message))
      return help;
    const date = finish ? day : resolveDate((add || defer)[2], day);
    if (!date || date < day)
      return "Use today, tomorrow, a weekday or a valid YYYY-MM-DD from today onwards.";
    const matches = rows.filter((r) => !r.done && key(r.text) === key(text));
    if (matches.length > 1)
      return "Multiple open commitments match. Review their notes first.";
    const existing = matches[0];
    const source = input.spoken === true ? "voice" : "text";
    if (add) {
      if (existing)
        return (
          "Already tracked. " +
          describe(existing, day) +
          ". Use defer to change the date."
        );
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      if (realpathSync(folder) !== folder)
        throw Error("Check the commitments folder.");
      const note =
        "---\ntags: [personal]\ndue: " +
        date +
        "\ncompleted: open\n---\n# " +
        text +
        "\n\n## History\n\n- " +
        day +
        " · Jarvis " +
        source +
        " · " +
        input.message.trim() +
        " · Due " +
        date +
        "\n";
      writeFileSync(join(folder, randomUUID() + ".md"), note, {
        mode: 0o600,
        flag: "wx",
      });
      return "Tracked. " + describe({ text, due: date }, day);
    }
    if (!existing)
      return "No open commitment with that exact title. Say “Show my commitments”.";
    if (defer && existing.due === date)
      return "Already scheduled. " + describe(existing, day);
    const change = finish
      ? "Completed"
      : "Moved from " + existing.due + " to " + date;
    const updated = existing.raw.replace(
      finish ? "\ncompleted: open\n" : "\ndue: " + existing.due + "\n",
      finish ? "\ncompleted: " + day + "\n" : "\ndue: " + date + "\n",
    );
    const tmp = existing.file + "." + randomUUID() + ".tmp";
    writeFileSync(
      tmp,
      updated + "\n- " + day + " · Jarvis " + source + " · " + change + "\n",
      { mode: 0o600, flag: "wx" },
    );
    renameSync(tmp, existing.file);
    return change + " · " + existing.text;
  }
  return { command, due };
}
export const commitments = commitmentStore(
  join(homedir(), "Desktop/Coding/second brain/second brain"),
);
