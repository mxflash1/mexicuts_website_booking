import { verified, unverified } from "./readback.mjs";
import { createRequire } from "node:module";
import { brisbaneDate, minutes } from "../model.mjs";
const require = createRequire(import.meta.url);
const { FieldValue } = require("@google-cloud/firestore");
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
function check(ok, reason = "Booking data changed. Review the move again.") {
  if (!ok) throw Object.assign(Error(reason), { publicReason: reason });
}
function slot(day, n) {
  check(
    Number.isInteger(n) && n >= 0 && n < 1440,
    "Choose a time within the destination day.",
  );
  const h = Math.floor(n / 60);
  return (
    day +
    " " +
    String(h % 12 || 12).padStart(2, "0") +
    ":" +
    String(n % 60).padStart(2, "0") +
    (h >= 12 ? " PM" : " AM")
  );
}
function dateOK(day) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(day) &&
    day >= brisbaneDate() &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().startsWith(day)
  );
}
function hours(config, date) {
  const weekday = new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    timeZone: "Australia/Brisbane",
  }).format(new Date(date));
  return config.dateOverrides?.[date] || config.businessHours?.[weekday];
}
export function moves(rows, reservations, config, p, message) {
  const batch = p.target.toLowerCase() === "all";
  const dest = p.until || p.date;
  check(
    dateOK(p.date) &&
      dateOK(dest) &&
      p.target &&
      (!p.start || time.test(p.start)),
    "Specify the client, current date and destination.",
  );
  check(
    !batch ||
      (/\b(all|every|everyone)\b/i.test(message) && !p.start && p.offset),
    "Specify all appointments and a shift in minutes.",
  );
  check(
    p.offset
      ? /^[+-]?\d{1,3}$/.test(p.offset) && Number(p.offset) !== 0
      : time.test(p.end),
    "Give a new time or a shift in minutes.",
  );
  const selected = rows.filter(
    (b) =>
      b.timeSlot.startsWith(p.date + " ") &&
      (b.status || "approved") === "approved" &&
      (batch ||
        b.name.trim().toLowerCase() === p.target.trim().toLowerCase()) &&
      (!p.start || minutes(b.timeSlot.slice(11)) === minutes(p.start)),
  );
  check(
    selected.length > 0 &&
      selected.length <= 20 &&
      (batch || selected.length === 1),
    "Choose one matching booking or up to 20 appointments on one day.",
  );
  const day = hours(config, dest);
  check(
    day?.enabled && !config.blockedDates?.[dest],
    "The destination day is closed.",
  );
  const duration = (b) =>
    Number(
      b.durationMinutes ||
        hours(config, b.timeSlot.slice(0, 10))?.slotDuration ||
        30,
    );
  const ids = new Set(selected.map((b) => b.id));
  const busy = [
    ...rows.filter((b) => !ids.has(b.id)),
    ...reservations.filter((r) => !ids.has(r.bookingId)),
  ]
    .filter((b) => b.timeSlot.startsWith(dest + " "))
    .map((b) => [minutes(b.timeSlot.slice(11)), duration(b)]);
  for (const w of [
    ...(config.blockedTimes?.[dest] || []),
    ...(config.lunchBreak?.enabled ? [config.lunchBreak] : []),
  ])
    busy.push([
      minutes(w.startTime),
      minutes(w.endTime) - minutes(w.startTime),
    ]);
  const future = (date, n) =>
    Date.parse(date + "T00:00:00+10:00") + n * 60000 > Date.now();
  return selected.map((b) => {
    const was = minutes(b.timeSlot.slice(11)),
      start = p.offset ? was + Number(p.offset) : minutes(p.end),
      length = duration(b);
    const next = slot(dest, start);
    check(
      b.timeSlot !== next && future(p.date, was) && future(dest, start),
      "Only future appointments can be moved to a new time.",
    );
    check(
      length > 0 &&
        start >= minutes(day.startTime) &&
        start + length <=
          (day.endTime === "00:00" ? 1440 : minutes(day.endTime)) &&
        busy.every(
          ([t, len]) => len > 0 && (start >= t + len || start + length <= t),
        ),
      "The move would overlap another booking, a break or closed hours. Nothing changed.",
    );
    const old = reservations.find((r) => r.timeSlot === b.timeSlot);
    check(!old || old.bookingId === b.id);
    busy.push([start, length]);
    return {
      id: b.id,
      name: b.name,
      from: b.timeSlot,
      to: next,
      durationMinutes: length,
    };
  });
}
export async function movePreview(db, p, message) {
  const days = [...new Set([p.date, p.until || p.date])].sort();
  check(days.every(dateOK), "Give current or future appointment dates.");
  async function read(tx) {
    const get = (ref) => (tx ? tx.get(ref) : ref.get());
    const config = (await get(db.doc("settings/availability"))).data();
    const locks = [],
      rows = [],
      reservations = [];
    for (const date of days) {
      const ref = db.doc("bookingDayLocks/" + date);
      locks.push({
        ref,
        revision: ((await get(ref)).data()?.revision || 0) + 1,
      });
      for (const [collection, list] of [
        ["bookings", rows],
        ["bookedSlots", reservations],
      ]) {
        const docs = await get(
          db
            .collection(collection)
            .where("timeSlot", ">=", date + " ")
            .where("timeSlot", "<=", date + "\uf8ff"),
        );
        for (const d of docs.docs)
          list.push({
            ...d.data(),
            id: d.id,
            version: d.updateTime?.toMillis(),
          });
      }
    }
    return {
      locks,
      changes: moves(rows, reservations, config, p, message),
      rows,
      reservations,
    };
  }
  const preview = await read();
  const slotRef = (value) =>
    db.doc("bookedSlots/" + value.replace(/[\s:]/g, "_"));
  return {
    message:
      "Move appointments in Brisbane? Clients won’t be messaged.\n" +
      preview.changes
        .map((c) => c.name + " · " + c.from + " → " + c.to)
        .join("\n"),
    confirmLabel: "Move " + preview.changes.length,
    run: async () => {
      await db.runTransaction(async (tx) => {
        const fresh = await read(tx);
        check(
          JSON.stringify(fresh.changes) === JSON.stringify(preview.changes),
        );
        const original = new Set(fresh.changes.map((c) => c.from));
        const targets = new Set(fresh.changes.map((c) => c.to));
        for (const c of fresh.changes) {
          check(
            fresh.rows.find((b) => b.id === c.id).version ===
              preview.rows.find((b) => b.id === c.id).version,
          );
          const current = await tx.get(slotRef(c.from)),
            next = await tx.get(slotRef(c.to));
          check(!current.exists || current.data().bookingId === c.id);
          check(
            !next.exists ||
              (original.has(c.to) &&
                fresh.changes.some(
                  (x) => x.from === c.to && x.id === next.data().bookingId,
                )),
          );
        }
        for (const lock of fresh.locks)
          tx.set(lock.ref, { revision: lock.revision });
        for (const c of fresh.changes) {
          if (!targets.has(c.from)) tx.delete(slotRef(c.from));
          tx.set(slotRef(c.to), {
            timeSlot: c.to,
            bookingId: c.id,
            durationMinutes: c.durationMinutes,
            createdAt: FieldValue.serverTimestamp(),
          });
          tx.update(db.doc("bookings/" + c.id), {
            timeSlot: c.to,
            durationMinutes: c.durationMinutes,
            reminderSent: false,
            reminderSentAt: FieldValue.delete(),
            rescheduledAt: FieldValue.serverTimestamp(),
          });
        }
      });
      const checks=await Promise.all(preview.changes.flatMap(c=>[
        verified(db.doc("bookings/"+c.id),{timeSlot:c.to}),
        verified(slotRef(c.to),{bookingId:c.id})
      ]));
      if(!checks.every(Boolean))return unverified;
      return (
        "Moved " +
        preview.changes.length +
        " appointments. No client messages sent."
      );
    },
  };
}
