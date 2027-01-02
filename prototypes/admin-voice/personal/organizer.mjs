import { calendarBoard, calendarRange } from "./calendar.js";
import { apple, readDay, instant } from "./apple.mjs";
import { brainPlan } from "./brain.mjs";
import { mailSummary } from "./mail.mjs";
import { brisbaneDate } from "../model.mjs";
const kinds = [
  "none",
  "clarify",
  "capture",
  "append",
  "search",
  "events",
  "reminders",
  "event",
  "reminder",
  "complete",
];
const fields = ["kind", "title", "text", "date", "time", "end", "list", "days"];
const schema = {
  type: "object",
  additionalProperties: false,
  required: fields,
  properties: {
    ...Object.fromEntries(fields.map((k) => [k, { type: "string" }])),
    kind: { type: "string", enum: kinds },
  },
};
function preview(request, confirmLabel, message, call) {
  return {
    confirmLabel,
    message: confirmLabel + "? " + message + " · " + request.list,
    run: async () => {
      if ((await call(request)).saved !== true)
        throw Error("Save not verified. Check Apple before retrying.");
      return (
        (request.op === "complete" ? "Completed " : "Saved ") +
        request.title +
        " in " +
        request.list +
        "."
      );
    },
  };
}
export async function organize(
  message,
  ask,
  signal,
  { call = apple, root, mail = mailSummary } = {},
) {
  const q = message.trim().replace(/^(?:hey )?jarvis[, ]+/i, "");
  if (
    /^(?:(?:show|check|read|summarise|summarize|brief me on|any)(?: me)?(?: my)?(?: recent| unread| new)? )?(?:e-?mails?|gmail|outlook|mail|(?:gmail (?:and|&) outlook))(?: inbox| summary| update| briefing)?[?.! ]*$/i.test(
      q,
    )
  )
    return { message: await mail(signal) };
  if (
    !/\b(second brain|remember|recall|capture|notes?|obsidian|remind me|reminders?|calendar|events?)\b/i.test(
      q,
    )
  )
    return null;
  const capture = q.match(
    /^(?:remember(?: that)?|capture(?: this)?(?: in (?:my )?second brain)?|take a note)[,: ]+(.+)$/i,
  );
  if (capture && !q.endsWith("?"))
    return brainPlan({ kind: "capture", text: capture[1] }, root);
  const search = q.match(
    /^(?:search|check|find in) (?:my )?(?:second brain|notes|obsidian) (?:for )?(.+?)[?.!]*$/i,
  );
  if (search) return brainPlan({ kind: "search", title: search[1] }, root);
  const quick = q.match(
    /^(?:(?:what['’]s on|what is on|show|check|read|list)(?: me)? )?(?:my )?(?:apple )?(calendar(?: today)?|reminders)[?.! ]*$/i,
  );
  const p = quick
    ? {
        ...Object.fromEntries(fields.map((k) => [k, ""])),
        kind: quick[1].toLowerCase() === "reminders" ? "reminders" : "events",
      }
    : await ask(
        `Parse one personal request only. Today in Brisbane is ${brisbaneDate()}. No tools. Return none for business bookings, unrelated requests, email, unsupported operations and negations. For Second Brain: capture a new note with verbatim text, append verbatim text to an exact note title, or search with title containing a short literal search phrase. For Apple: events lists calendar by first date and days (1-31); reminders lists open reminders (date only if explicitly filtering by due date). event creates a timed calendar event, reminder creates a reminder, complete finishes one reminder by exact title. Use list only if explicitly named. Never assume a date or time for a new item. date YYYY-MM-DD, time and end HH:mm 24h. Unused fields empty strings. Clarify ambiguous or multiple changes. User request: ` +
          JSON.stringify(q),
        schema,
        signal,
      );
  if (!kinds.includes(p.kind) || !fields.every((k) => typeof p[k] === "string"))
    throw Error("Please rephrase that request.");
  const { kind, title, date, time, end, list } = p;
  if (kind === "none") return null;
  if (kind === "clarify")
    return {
      message: "Give me one request with the title and any date or time.",
    };
  if (["search", "capture", "append"].includes(kind)) return brainPlan(p, root);
  const isEvent = kind.startsWith("event");
  const day = date || brisbaneDate();
  const data = await readDay(
    day,
    kind === "events" ? Number(p.days || 1) : 1,
    call,
  );
  if (data[isEvent ? "events" : "reminders"] !== "granted")
    return {
      message:
        "Allow Jarvis full access to " +
        (isEvent ? "Calendars" : "Reminders") +
        " on your MacBook Air. Ask “What’s next?” on the Air to enable access.",
    };
  if (kind === "events") {
    const rows = data.eventList.filter((e) => !list || list === e.list);
    const days = Number(p.days || 1);
    const calendar = calendarBoard(
      {
        day,
        start: day,
        days,
        view:
          days === 1
            ? "day"
            : days > 7 &&
                day.endsWith("-01") &&
                days === calendarRange(day, "month").days
              ? "month"
              : "week",
      },
      rows,
      brisbaneDate(),
    );
    return {
      calendar,
      speech: calendar.summary,
      message:
        rows
          .slice(0, 12)
          .map(
            (e) =>
              (e.allDay === "yes"
                ? e.start.slice(0, 10) + " all day"
                : e.start + "–" + e.end.slice(11)) +
              " · " +
              e.title,
          )
          .join("\n") +
          (rows.length > 12 ? "\nAnd " + (rows.length - 12) + " more." : "") ||
        "No events in that range.",
    };
  }
  if (kind === "reminders") {
    const rows = data.reminderList
      .filter(
        (r) => (!list || list === r.list) && (!date || r.due.startsWith(date)),
      )
      .sort((a, b) => (a.due || "~").localeCompare(b.due || "~"));
    return {
      message:
        rows
          .slice(0, 12)
          .map((r) => [r.due, r.title, r.list].filter(Boolean).join(" · "))
          .join("\n") +
          (rows.length > 12 ? "\nAnd " + (rows.length - 12) + " more." : "") ||
        "No matching open reminders.",
    };
  }
  if (!title.trim() || title.length > 300)
    throw Error("Give me a short title.");
  if (kind === "complete") {
    const hits = data.reminderList.filter(
      (r) =>
        r.title.toLowerCase() === title.toLowerCase() &&
        (!list || list === r.list),
    );
    if (hits.length !== 1)
      throw Error("Give me one exact reminder title and list.");
    const r = hits[0];
    return preview(
      {
        op: kind,
        id: r.id,
        title: r.title,
        list: r.list,
        revision: r.revision,
      },
      "Complete reminder",
      r.title + " " + r.due,
      call,
    );
  }
  const target = list || (isEvent ? data.eventDefault : data.reminderDefault);
  if (!target) throw Error("Name a calendar or reminder list.");
  const request = { op: kind, title, list: target };
  if (time && !date) throw Error("Which date?");
  if (date) request.start = instant(date, time || "00:00");
  if (isEvent) {
    if (!date || !time)
      throw Error("What day and time should the event start?");
    request.end = end
      ? instant(date, end)
      : new Date(Date.parse(request.start) + 3600000)
          .toISOString()
          .replace(".000Z", "Z");
    if (request.end <= request.start)
      throw Error("Give an end time after the start.");
    const conflict = data.eventList.some(
      (e) =>
        e.allDay !== "yes" &&
        instant(...e.start.split(" ")) < request.end &&
        instant(...e.end.split(" ")) > request.start,
    );
    return preview(
      request,
      "Create event",
      title +
        " · " +
        date +
        " " +
        time +
        (end ? "–" + end : " for 1 hour") +
        " Brisbane" +
        (conflict ? " · Overlaps another event" : ""),
      call,
    );
  }
  request.timed = time ? "yes" : "no";
  return preview(
    request,
    "Add reminder",
    [title, date, time ? time + " Brisbane" : ""].filter(Boolean).join(" · "),
    call,
  );
}
