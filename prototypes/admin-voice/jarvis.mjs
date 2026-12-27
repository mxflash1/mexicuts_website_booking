import { minutes } from "./model.mjs";

function clock(t) {
  const h = Math.floor(t / 60);
  return (
    (h % 12 || 12) +
    ":" +
    String(t % 60).padStart(2, "0") +
    (h % 24 < 12 ? " am" : " pm") +
    (t >= 1440 ? " tomorrow" : "")
  );
}

function answer(message, rows = [], drafts = []) {
  return { kind: "answer", message, bookingIds: rows.map((b) => b.id), drafts };
}

// Local, read-only shortcuts. Leave compound instructions and writes to the
// existing interpreter and confirmation service.
export function jarvis(
  text,
  { today, bookings, availability: config, loadedAt },
) {
  const q = text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[,.!?]/g, "")
    .trim()
    .replace(/^(?:hey )?jarvis +/, "")
    .replace(/ +please$/, "");
  const delay = q.match(
    /^(?:im |were )?(?:running )?(\d{1,3}) (?:minutes?|mins?) (?:late|behind)$/,
  );
  const walk = q.match(
    /^(?:can i fit (?:in )?a |find (?:me )?a )?(?:(\d{1,3})[ -](?:minutes?|mins?) )?(walk[ -]?in|break)(?: in)?(?: now| today)?$/,
  );
  const next =
    /^(?:whos next|who is next|whos up next|next client|whos my next client)$/.test(
      q,
    );
  const brief =
    /^(?:brief me|morning briefing|daily briefing|todays briefing|hows (?:today|tomorrow)(?: looking)?|how are we looking(?: today| tomorrow)?|tomorrows briefing)$/.test(
      q,
    );
  if (!delay && !walk && !next && !brief) return null;

  const tomorrow = q.includes("tomorrow");
  const date = tomorrow
    ? new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10)
    : today;
  const weekday = new Date(date).toLocaleDateString("en-AU", {
    weekday: "long",
    timeZone: "Australia/Brisbane",
  });
  const base = config.businessHours?.[weekday];
  const day = config.dateOverrides?.[date] ?? base;
  const slot = Number(day?.slotDuration) || Number(base?.slotDuration) || 30;
  const duration = (b) =>
    Number(b.durationMinutes) > 0 ? Number(b.durationMinutes) : slot;
  const now = tomorrow
    ? 0
    : Math.ceil(
        (Date.parse(loadedAt) - Date.parse(today + "T00:00:00+10:00")) / 60000,
      );
  const start = (b) => minutes(b.timeSlot.slice(11));
  const rows = bookings
    .filter(
      (b) =>
        b.timeSlot.startsWith(date + " ") &&
        ![
          "cancelled",
          "canceled",
          "rejected",
          "declined",
          "no-show",
          "no_show",
        ].includes(b.status),
    )
    .sort((a, b) => start(a) - start(b));
  const confirmed = rows.filter((b) => b.status === "approved");
  const upcoming = confirmed.filter((b) => start(b) >= now);
  const first = upcoming[0];
  const intro = first
    ? first.name +
      " at " +
      clock(start(first)) +
      (first.service ? " for " + first.service : "") +
      "."
    : "No more confirmed starts today.";
  if (next) {
    if (!first) return answer(intro);
    // A family may share a number. Require the same name and a full mobile.
    const mobile = (b) =>
      String(b.phone || "")
        .replace(/\D/g, "")
        .replace(/^614/, "04");
    const number = mobile(first);
    const previous =
      /^04\d{8}$/.test(number) &&
      bookings
        .filter(
          (b) =>
            b.status === "approved" &&
            b.timeSlot.slice(0, 10) < today &&
            mobile(b) === number &&
            b.name.trim().toLowerCase() === first.name.trim().toLowerCase(),
        )
        .sort(
          (a, b) =>
            b.timeSlot.slice(0, 10).localeCompare(a.timeSlot.slice(0, 10)) ||
            start(b) - start(a),
        )[0];
    const memory = previous?.service
      ? " Their last booking on file in the past 30 days was for " +
        previous.service +
        "."
      : "";
    return answer(intro + memory, [first]);
  }
  if (brief) {
    const pending = rows.filter((b) => b.status === "pending");
    const priced = confirmed.filter(
      (b) =>
        b.price != null && b.price !== "" && Number.isFinite(Number(b.price)),
    );
    const value = priced.reduce((sum, b) => sum + Number(b.price), 0);
    const total = priced.length
      ? ", $" +
        Number(value.toFixed(2)) +
        " in " +
        (priced.length < confirmed.length ? "known prices" : "booked services")
      : "";
    return answer(
      (tomorrow ? "Tomorrow" : "Today") +
        " you have " +
        confirmed.length +
        " confirmed" +
        total +
        " and " +
        pending.length +
        " pending." +
        (first ? " " + (tomorrow ? "First" : "Next") + " up is " + intro : ""),
      rows.filter((b) => start(b) >= now || b.status === "pending"),
    );
  }

  const blocks = [...(config.blockedTimes?.[date] || [])];
  if (config.lunchBreak?.enabled) blocks.push(config.lunchBreak);
  const windows = blocks.map((b) => ({
    from: minutes(b.startTime),
    to: b.endTime === "00:00" ? 1440 : minutes(b.endTime),
  }));
  if (windows.some((w) => !Number.isFinite(w.from + w.to) || w.to <= w.from))
    return answer(
      "Check today's blocked times in Calendar before planning around them.",
    );
  const close = day?.endTime === "00:00" ? 1440 : minutes(day?.endTime);
  if (walk) {
    const length = Number(walk[1] ?? slot);
    if (
      !length ||
      !day?.enabled ||
      config.blockedDates?.[date] ||
      !Number.isFinite(minutes(day.startTime) + close)
    )
      return answer(
        "I can't verify an opening in today's hours. Check Calendar.",
      );
    let cursor = Math.max(now, minutes(day.startTime));
    windows.push(
      ...rows.map((b) => ({ from: start(b), to: start(b) + duration(b) })),
    );
    for (const w of windows.sort((a, b) => a.from - b.from)) {
      if (cursor + length <= w.from) break;
      cursor = Math.max(cursor, w.to);
    }
    if (cursor + length > close)
      return answer(
        "No uninterrupted " + length + "-minute gap left in today's hours.",
      );
    return answer(
      "The first " +
        length +
        "-minute gap is " +
        clock(cursor) +
        " to " +
        clock(cursor + length) +
        ". Nothing is reserved.",
    );
  }

  if (!first) return answer(intro);
  if (!Number(delay[1])) return answer("No delay to plan for.");
  // Interpret the delay as applying to the next confirmed start. Gaps
  // absorb the overrun. Never assume a blocked period can be worked through.
  let cursor = start(first) + Number(delay[1]);
  const affected = [],
    drafts = [],
    estimates = [];
  let warning = "";
  for (const b of rows.filter((b) => start(b) >= start(first))) {
    if (cursor <= start(b)) break;
    const finish = cursor + duration(b);
    if (
      b.status !== "approved" ||
      !day?.enabled ||
      config.blockedDates?.[date] ||
      !Number.isFinite(close) ||
      finish > close ||
      windows.some((w) => w.from < finish && w.to > start(b))
    ) {
      warning =
        " Check " +
        b.name +
        " at " +
        clock(start(b)) +
        " manually before moving anyone further.";
      break;
    }
    affected.push(b);
    estimates.push(b.name + " could start at " + clock(cursor));
    drafts.push({
      id: b.id,
      text:
        "Hi " +
        b.name.split(/\s+/)[0] +
        ", it's Matias from MexiCuts. I'm running behind today. Would " +
        clock(cursor) +
        " instead of " +
        clock(start(b)) +
        " work for you?",
    });
    cursor = finish;
  }
  return answer(
    (affected.length
      ? "Assuming the delay starts with your next client, " +
        estimates.join(", ") +
        "."
      : "I can't safely shift the next booking.") +
      warning +
      " Nothing sent or moved.",
    affected,
    drafts,
  );
}
