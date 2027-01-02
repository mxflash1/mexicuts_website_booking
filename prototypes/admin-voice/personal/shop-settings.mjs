import { verified, unverified } from "./readback.mjs";
import { minutes } from "../model.mjs";

function requireValue(ok, message) {
  if (!ok) throw Object.assign(Error(message), { publicReason: message });
}
function update(db, doc, fields, message, confirmLabel) {
  return {
    message,
    confirmLabel,
    run: async () => {
      await db.runTransaction(async (tx) => {
        const fresh = await tx.get(doc.ref);
        requireValue(
          fresh.exists && fresh.updateTime.isEqual(doc.updateTime),
          "The record has changed. Please review it again.",
        );
        tx.update(doc.ref, fields);
      });
      if(!await verified(doc.ref,fields))return unverified;
      return confirmLabel + " · saved in Admin.";
    },
  };
}
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export async function shopSettings(db, p) {
  const { kind, target, start, end, text } = p;
  if (kind === "clients" || kind === "approveClient") {
    const pending = kind === "approveClient" || text === "pending";
    const users = db.collection("users");
    const list = await (
      pending ? users.where("accountStatus", "==", "pending") : users
    )
      .select("name", "phone", "accountStatus", "bookingCount")
      .get();
    const rows = list.docs.filter(
      (d) =>
        d.data().name &&
        (!target ||
          d.data().name.trim().toLowerCase() === target.trim().toLowerCase()),
    );
    if (kind === "clients")
      return {
        message:
          rows.length +
          " matching " +
          (pending ? "pending " : "") +
          "accounts.\n" +
          rows
            .slice(0, 25)
            .map((d) => {
              const x = d.data();
              return [
                x.name,
                x.accountStatus,
                x.bookingCount == null ? "" : x.bookingCount + " linked",
              ]
                .filter(Boolean)
                .join(" · ");
            })
            .join("\n"),
      };
    requireValue(
      target && rows.length === 1,
      "Name one pending account exactly.",
    );
    const doc = rows[0],
      client = doc.data();
    const owned = db.collection("bookings").where("userId", "==", doc.id);
    return {
      message:
        "Approve the pending account for " +
        client.name +
        " · number ending " +
        String(client.phone || "unknown").slice(-4) +
        "? No guest bookings will be linked.",
      confirmLabel: "Approve account",
      run: async () => {
        await db.runTransaction(async (tx) => {
          const current = await tx.get(doc.ref);
          requireValue(
            current.exists &&
              current.updateTime.isEqual(doc.updateTime) &&
              current.data().accountStatus === "pending",
            "Account changed. Review again.",
          );
          const bookings = await tx.get(owned);
          tx.update(doc.ref, {
            accountStatus: "approved",
            bookingCount: bookings.size,
          });
        });
        if(!await verified(doc.ref,{accountStatus:"approved"}))return unverified;
        return "Account approved without linking guest bookings.";
      },
    };
  }
  if (kind === "bookingNote") {
    requireValue(
      /^\d{4}-\d\d-\d\d$/.test(p.date) &&
        target &&
        text.trim() &&
        text.length <= 1000,
      "Give a name, booking date and note to append.",
    );
    const list = await db
      .collection("bookings")
      .where("timeSlot", ">=", p.date + " ")
      .where("timeSlot", "<=", p.date + "\uf8ff")
      .get();
    const matches = list.docs.filter(
      (d) =>
        d.data().name?.trim().toLowerCase() === target.trim().toLowerCase() &&
        (!start || minutes(d.data().timeSlot.slice(11)) === minutes(start)),
    );
    requireValue(
      matches.length === 1,
      "Choose one appointment by name and time.",
    );
    const doc = matches[0],
      b = doc.data();
    return update(
      db,
      doc,
      { notes: [b.notes, text].filter(Boolean).join("\n") },
      "Append to " + b.name + " · " + b.timeSlot + "?\n" + text,
      "Add booking note",
    );
  }
  const doc = await db.doc("settings/availability").get(),
    a = doc.data();
  const off = text === "off";
  requireValue(
    off || (clock.test(start) && clock.test(end) && start < end),
    "Give a valid opening and closing time.",
  );
  const range = { enabled: !off, startTime: start, endTime: end };
  if (kind === "lunch")
    return update(
      db,
      doc,
      { lunchBreak: off ? { ...a.lunchBreak, enabled: false } : range },
      off
        ? "Disable the recurring lunch break?"
        : "Set lunch every open day to " +
            start +
            "–" +
            end +
            " Brisbane? Existing bookings stay in place.",
      "Change lunch break",
    );
  const day = Object.keys(a.businessHours).find(
    (k) => k.toLowerCase() === target.toLowerCase(),
  );
  requireValue(kind === "weeklyHours" && day, "Give one weekday.");
  const old = a.businessHours[day];
  const duration = Number(p.offset || old.slotDuration || 30);
  requireValue(
    [15, 30, 45, 60].includes(duration),
    "Use 15, 30, 45 or 60 minute slots.",
  );
  const value = off
    ? { ...old, enabled: false }
    : { ...range, slotDuration: duration };
  const labels = { ...a.displayText?.scheduleText };
  if (off) delete labels[day];
  else labels[day] = day + "s: " + start + " – " + end;
  return update(
    db,
    doc,
    { ["businessHours." + day]: value, "displayText.scheduleText": labels },
    (off
      ? "Close every " + day
      : "Set every " +
        day +
        " to " +
        start +
        "–" +
        end +
        " Brisbane, " +
        duration +
        " minute slots") +
      "? Existing bookings and date overrides stay in place.",
    "Change weekly hours",
  );
}
