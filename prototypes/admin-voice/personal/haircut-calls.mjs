import { brisbaneDate, minutes } from "../model.mjs";

// Admin has scheduled appointments, not a live chair sensor. Its calendar
// renders 30 minutes when the booking has no explicit duration.
export function cutting(data, now) {
  if (
    !data ||
    data.today !== brisbaneDate(now) ||
    !Array.isArray(data.bookings)
  )
    return false;
  const midnight = Date.parse(data.today + "T00:00:00+10:00");
  return data.bookings.some((b) => {
    if (
      b.status !== "approved" ||
      b.attendanceStatus === "no-show" ||
      !b.timeSlot?.startsWith(data.today + " ")
    )
      return false;
    const time = b.timeSlot.slice(11);
    if (!/^(?:0?[1-9]|1[0-2]):[0-5]\d (?:AM|PM)$/i.test(time)) return false;
    const duration = b.durationMinutes ?? 30;
    if (!Number.isInteger(duration) || duration <= 0 || duration > 240)
      return false;
    const start = midnight + minutes(time) * 60000;
    return +now >= start && +now < start + duration * 60000;
  });
}

export function haircutCalls({ snapshot, native, clock = () => new Date() }) {
  async function ring(ticket) {
    try {
      const data = await snapshot();
      if (!cutting(data, clock())) return "outside";
      return (await native.post("voip", undefined, ticket, { suiteOnly: true }))
        ? "called"
        : "unavailable";
    } catch {
      return "unavailable";
    }
  }
  return {
    async urgent(ticket) {
      return (await ring(ticket)) === "called";
    },
    async test() {
      const result = await ring();
      if (result === "called")
        return "Apple accepted the MexiCuts Assistant test call during your booked haircut.";
      const reason =
        result === "outside"
          ? "No active haircut in Admin."
          : "Couldn’t verify the haircut or deliver a call.";
      const sent = await native.post(
        "alert",
        "Call test · " + reason + " Notifications only.",
        undefined,
        { suiteOnly: true },
      );
      return (
        reason +
        (sent
          ? " Apple accepted a test notification."
          : " The test notification was unavailable.")
      );
    },
  };
}

// Resolve the exact unhandled ticket only when the owner asks to hear it.
export function callMessage(queue, { id, senderOnly }, now = Date.now()) {
  const row = queue.items.find(
    (x) =>
      x.id === id &&
      x.level === "call" &&
      !x.archived &&
      !x.hidden &&
      ["Instagram", "TikTok", "iMessage"].includes(x.platform) &&
      now >= x.created &&
      now - x.created < 1800000,
  );
  return {
    privateMessage: true,
    message: row
      ? row.platform +
        " from " +
        row.name +
        (senderOnly === true ? "." : ". They wrote: " + row.text)
      : "That urgent message is no longer available. Check Inbox.",
  };
}

// Answer common chair-side questions from a fresh Admin snapshot.
export async function chairQuestion(message, snapshot, now = new Date()) {
  const q = message
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[?.!]+$/, "")
    .trim();
  const next =
    /^(?:who(?:'s| is) (?:up )?next|(?:who|when|what time)(?:'s| is) (?:my |the )?next (?:booking|appointment|client|cut|haircut)|how long (?:until|till) (?:my |the )?next (?:booking|appointment|client|cut|haircut))$/.test(
      q,
    );
  const left =
    /^(?:how (?:long|much time) (?:do i have|is) left(?: (?:on|in|for) (?:this|my) (?:cut|haircut|appointment))?|when does (?:this|my) (?:cut|haircut|appointment) (?:end|finish))$/.test(
      q,
    );
  if (!next && !left) return null;
  const data = await snapshot();
  const start = (b) =>
    Date.parse(b.timeSlot.slice(0, 10) + "T00:00:00+10:00") +
    minutes(b.timeSlot.slice(11)) * 60000;
  const rows = data.bookings.filter(
    (b) => b.status === "approved" && b.attendanceStatus !== "no-show",
  );
  if (next) {
    const b = rows
      .filter((b) => start(b) > +now)
      .sort((a, b) => start(a) - start(b))[0];
    if (!b) return "I found no upcoming approved bookings.";
    const when = b.timeSlot.startsWith(brisbaneDate(now))
      ? "today at " + b.timeSlot.slice(11)
      : b.timeSlot;
    return (
      "Next is " +
      b.name +
      " " +
      when +
      (b.service ? " for " + b.service : "") +
      "."
    );
  }
  const active = rows.filter((b) => cutting({ ...data, bookings: [b] }, now));
  if (active.length !== 1)
    return "I can’t identify one current haircut in Admin.";
  const b = active[0],
    remaining = Math.ceil((start(b) - now) / 60000 + (b.durationMinutes ?? 30));
  return (
    "About " +
    remaining +
    (remaining === 1 ? " minute" : " minutes") +
    " left in this booking."
  );
}
