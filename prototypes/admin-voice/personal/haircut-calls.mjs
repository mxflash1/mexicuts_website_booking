import { brisbaneDate, minutes } from "../model.mjs";

// Admin has scheduled appointments, not a live chair sensor. Its calendar
// renders 30 minutes when the booking has no explicit duration.
export function cutting(data, now) {
  if (!data || data.today !== brisbaneDate(now) || !Array.isArray(data.bookings)) return false;
  const midnight = Date.parse(data.today + "T00:00:00+10:00");
  return data.bookings.some(b => {
    if (b.status !== "approved" || !b.timeSlot?.startsWith(data.today + " ")) return false;
    const time = b.timeSlot.slice(11);
    if (!/^(?:0?[1-9]|1[0-2]):[0-5]\d (?:AM|PM)$/i.test(time)) return false;
    const duration = b.durationMinutes ?? 30;
    if (!Number.isInteger(duration) || duration <= 0 || duration > 240) return false;
    const start = midnight + minutes(time) * 60000;
    return +now >= start && +now < start + duration * 60000;
  });
}

export function haircutCalls({snapshot, native, clock = () => new Date()}) {
  async function ring(ticket) {
    try {
      const data = await snapshot();
      if (!cutting(data, clock())) return "outside";
      return await native.post("voip", undefined, ticket, {suiteOnly:true}) ? "called" : "unavailable";
    } catch {
      return "unavailable";
    }
  }
  return {
    async urgent(ticket) { return await ring(ticket) === "called"; },
    async test() {
      const result = await ring();
      if (result === "called") return "Apple accepted the MexiCuts Assistant test call during your booked haircut.";
      const reason = result === "outside" ? "No active haircut in Admin." : "Couldn’t verify the haircut or deliver a call.";
      const sent = await native.post("alert", "Call test · " + reason + " Notifications only.", undefined, {suiteOnly:true});
      return reason + (sent ? " Apple accepted a test notification." : " The test notification was unavailable.");
    }
  };
}
