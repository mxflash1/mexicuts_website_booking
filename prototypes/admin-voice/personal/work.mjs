import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export function workList(folder) {
  const file = join(folder, "tasks.json");
  function read() {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
  }
  function update(action) {
    const rows = read();
    if (action.type === "add") {
      const text = typeof action.text === "string" && action.text.trim();
      if (!text || text.length > 180) throw Error("Use 1–180 characters.");
      if (!rows.some((r) => r.text === text && !r.done))
        rows.push({ id: randomUUID(), text, done: false });
    } else if (action.type === "check" && typeof action.done === "boolean") {
      const row = rows.find((r) => r.id === action.id);
      if (!row) throw Error("Task unavailable.");
      row.done = action.done;
    } else throw Error("Invalid task.");
    writeFileSync(file + ".tmp", JSON.stringify(rows), { mode: 0o600 });
    renameSync(file + ".tmp", file);
    return rows;
  }
  return { read, update };
}
export function workSummary(data) {
  const tasks = data.tasks.filter((x) => !x.done);
  const counts = [
    data.inboxOnline
      ? data.messages.length + " open client texts"
      : "texts unavailable",
    data.requests
      ? data.requests.length + " pending bookings"
      : "bookings unavailable",
    tasks.length + " open tasks",
  ];
  const first = data.requests?.[0];
  return (
    "You have " +
    counts.join(", ") +
    ". " +
    (first
      ? "First booking to review: " + first.name + ", " + first.timeSlot + ". "
      : "") +
    tasks
      .slice(0, 4)
      .map((t) => t.text)
      .join(". ")
  );
}
export async function workCommand(text, store, load) {
  const query = text.trim().replace(/^(?:hey )?jarvis[, ]+/i, "");
  if (
    /^(?:(?:show|read|check|list)(?: me)?|do i have|are there|what are)(?: my| any| the)?(?: new| open| unread| recent)?(?: client| customer)? (?:texts?|messages?|sms)(?: for me)?[?.! ]*$/i.test(
      query,
    )
  ) {
    const data = await load();
    if (!data.inboxOnline) return "I can’t reach the SMS inbox right now.";
    if (!data.messages.length) return "No open client texts.";
    return (
      data.messages
        .slice(0, 3)
        .map(
          (m) =>
            "From " +
            [m.customerMatch, m.from].filter(Boolean).join(" · ") +
            ": " +
            m.body.slice(0, 240) +
            (m.body.length > 240 ? "…" : ""),
        )
        .join("\n") + "\nOpen Work to review and reply."
    );
  }
  if (
    /^(?:brief me|(?:give me |read |play )?(?:my |the )?(?:morning |daily |today’s |today's )?briefing)[?.! ]*$/i.test(
      query,
    )
  ) {
    const data = await load();
    const latest = data.projects?.[0];
    const openTasks = data.tasks.filter((t) => !t.done);
    return [
      data.brief,
      data.gap,
      data.agenda,
      data.inboxOnline
        ? data.messages.length
          ? data.messages.length +
            (data.messages.length === 1
              ? " open client text."
              : " open client texts.")
          : "No open texts."
        : "Texts unavailable.",
      openTasks.length
        ? "To do: " +
          openTasks
            .slice(0, 3)
            .map((t) => t.text)
            .join("; ") +
          "."
        : "",
      latest
        ? "Latest project update (" +
          latest.date +
          "): " +
          latest.title +
          ". " +
          latest.summary
        : "",
      data.tiktok?.summary,
    ]
      .filter(Boolean)
      .join("\n");
  }
  const complete = query.match(/^complete task[,: ]+(.+)$/i);
  if (complete) {
    const normalize = (s) =>
      s
        .trim()
        .replace(/[.!?]+$/, "")
        .toLowerCase();
    const found = store
      .read()
      .filter((t) => !t.done && normalize(t.text) === normalize(complete[1]));
    if (found.length !== 1)
      return "I couldn’t match one open task. Say the full task name or check Work.";
    store.update({ type: "check", id: found[0].id, done: true });
    return "Completed: " + found[0].text;
  }
  const add = query.match(/^add (?:a )?task[,: ]+(.{1,180})$/i);
  if (add) {
    const item = add[1].trim();
    store.update({ type: "add", text: item });
    return "On your list: " + item;
  }
  if (
    /^(?:what(?:’s|'s| is) (?:still )?(?:outstanding|pending|on my (?:list|plate)|left to do)|(?:show|read|list)(?: me)? (?:my )?(?:tasks|outstanding work|work list)|what do i need to do)[?.! ]*$/i.test(
      query,
    )
  )
    return workSummary(await load());
  return null;
}
