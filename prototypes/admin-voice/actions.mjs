import { randomUUID } from "node:crypto";
import { slotsFor } from "./model.mjs";
const sameBooking = (a, b) =>
  [
    "name",
    "timeSlot",
    "status",
    "paymentStatus",
    "paymentMethod",
    "service",
    "price",
  ].every(
    (k) =>
      (a[k] ??
        (k === "status"
          ? "approved"
          : k === "paymentStatus"
            ? "unpaid"
            : k === "paymentMethod"
              ? "pending"
              : k === "service"
                ? ""
                : null)) === (b[k] ?? null),
  );
export function appointmentDetails(a) {
  if (
    !a ||
    typeof a.name !== "string" ||
    !a.name.trim() ||
    a.name.length > 75 ||
    !Array.from(a.name).every((c) => /[a-zA-ZÀ-ÿ\s'\-.]/.test(c))
  )
    throw Error("Enter a valid client name.");
  let phone = String(a.phone || "").replace(/\D/g, "");
  if (phone.startsWith("0")) phone = "61" + phone.slice(1);
  if (!/^61\d{9}$/.test(phone))
    throw Error("Enter a valid Australian phone number.");
  if (!["Fade", "Trim", "Fade + Trim"].includes(a.service))
    throw Error("Choose Fade, Trim, or Fade + Trim.");
  if (!Number.isFinite(a.price) || a.price <= 0 || a.price > 10000)
    throw Error("Enter a valid price.");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(a.date) ||
    !/^\d{2}:\d{2} (AM|PM)$/.test(a.time)
  )
    throw Error("Choose a valid date and time.");
  return {
    name: a.name.trim(),
    phone,
    service: a.service,
    price: a.price,
    timeSlot: `${a.date} ${a.time}`,
  };
}
export function createActionService({
  db,
  serverTimestamp,
  syncCash = async () => {},
  now = () => Date.now(),
}) {
  const proposals = new Map();
  function propose(plan, uid) {
    if (!["cash", "accept", "create"].includes(plan.kind)) return plan;
    if ((plan.bookingIds || []).length > 20)
      throw Error("Please confirm at most 20 bookings at a time.");
    if (plan.kind === "create") appointmentDetails(plan.appointment);
    const actionId = randomUUID();
    proposals.set(actionId, { plan, uid, expires: now() + 300000 });
    for (const [id, p] of proposals)
      if (p.expires < now()) proposals.delete(id);
    return { ...plan, actionId };
  }
  async function apply(actionId, uid, idToken) {
    if (typeof actionId !== "string" || !/^[0-9a-f-]{36}$/.test(actionId))
      throw Error("Invalid confirmation.");
    const ref = db.collection("adminVoiceActions").doc(actionId);
    const outcome = await db.runTransaction(async (tx) => {
      const receipt = await tx.get(ref);
      if (receipt.exists) {
        if (receipt.data().uid !== uid)
          throw Error("This confirmation belongs to another account.");
        return {
          ...receipt.data().result,
          replayed: true,
          ...(receipt.data().kind === "cash" &&
          receipt.data().sheetSync !== "requested"
            ? {
                warning:
                  "Payment saved. Payment-sheet sync needs checking in Payments.",
              }
            : {}),
        };
      }
      const proposal = proposals.get(actionId);
      if (!proposal || proposal.expires < now() || proposal.uid !== uid)
        throw Error(
          "This confirmation expired. Ask again to check the current bookings.",
        );
      const { plan } = proposal;
      let bookings = [],
        writes = [];
      if (plan.kind === "create") {
        const a = appointmentDetails(plan.appointment),
          date = plan.appointment.date;
        const settings = await tx.get(
          db.collection("settings").doc("availability"),
        );
        const day = await tx.get(
          db
            .collection("bookings")
            .where("timeSlot", ">=", date)
            .where("timeSlot", "<", date + "\uf8ff"),
        );
        const slotRef = db
            .collection("bookedSlots")
            .doc(a.timeSlot.replace(/[\s:]/g, "_")),
          slot = await tx.get(slotRef);
        if (
          slot.exists ||
          !slotsFor(
            date,
            settings.data() || {},
            day.docs.map((d) => d.data()),
            new Date(now()),
          ).includes(a.timeSlot)
        )
          throw Error(
            "That time has been taken or is no longer available. Ask for another time.",
          );
        const users = await tx.get(
          db
            .collection("users")
            .where("phone", "in", [
              a.phone,
              "+" + a.phone,
              "0" + a.phone.slice(2),
            ])
            .limit(2),
        );
        const bookingRef = db.collection("bookings").doc("voice-" + actionId);
        const record = {
          ...a,
          status: "approved",
          adminCreated: true,
          paymentStatus: "unpaid",
          paymentMethod: "pending",
          notes: "Created with MexiCuts Voice",
          timestamp: serverTimestamp(),
          voiceActionId: actionId,
        };
        if (users.docs.length === 1) record.userId = users.docs[0].id;
        writes.push(
          () => tx.create(bookingRef, record),
          () =>
            tx.set(slotRef, {
              timeSlot: a.timeSlot,
              bookingId: bookingRef.id,
              createdAt: serverTimestamp(),
            }),
        );
        bookings = [
          {
            id: bookingRef.id,
            ...a,
            status: "approved",
            paymentStatus: "unpaid",
            paymentMethod: "pending",
          },
        ];
      } else {
        const refs = plan.bookingIds.map((id) =>
          db.collection("bookings").doc(id),
        );
        const docs = await Promise.all(refs.map((r) => tx.get(r)));
        for (let i = 0; i < docs.length; i++) {
          const doc = docs[i],
            expected = plan.bookings.find((b) => b.id === doc.id);
          if (!doc.exists || !expected || !sameBooking(doc.data(), expected))
            throw Error(
              "A booking changed since the proposal. Ask again before saving.",
            );
          const b = doc.data();
          if (
            plan.kind === "cash" &&
            (b.paymentStatus === "paid" ||
              (b.status || "approved") !== "approved")
          )
            throw Error("Only approved, unpaid bookings can be marked paid.");
          if (plan.kind === "accept" && b.status !== "pending")
            throw Error("This booking is no longer pending.");
          bookings.push({
            id: doc.id,
            name: b.name,
            timeSlot: b.timeSlot,
            service: b.service || "",
            price: b.price ?? null,
            status:
              plan.kind === "accept" ? "approved" : b.status || "approved",
            paymentStatus:
              plan.kind === "cash" ? "paid" : b.paymentStatus || "unpaid",
            paymentMethod:
              plan.kind === "cash" ? "cash" : b.paymentMethod || "pending",
          });
          writes.push(() =>
            tx.update(
              refs[i],
              plan.kind === "cash"
                ? {
                    paymentStatus: "paid",
                    paymentMethod: "cash",
                    paymentConfirmedAt: serverTimestamp(),
                  }
                : { status: "approved" },
            ),
          );
        }
        if (plan.kind === "accept") {
          const settings = await tx.get(
            db.collection("settings").doc("availability"),
          );
          for (const b of bookings) {
            const date = b.timeSlot.slice(0, 10);
            const day = await tx.get(
              db
                .collection("bookings")
                .where("timeSlot", ">=", date)
                .where("timeSlot", "<", date + "\uf8ff"),
            );
            const slotRef = db
              .collection("bookedSlots")
              .doc(b.timeSlot.replace(/[\s:]/g, "_"));
            const slot = await tx.get(slotRef);
            if (
              (slot.exists && slot.data().bookingId !== b.id) ||
              !slotsFor(
                date,
                settings.data() || {},
                day.docs.filter((d) => d.id !== b.id).map((d) => d.data()),
                new Date(now()),
              ).includes(b.timeSlot)
            )
              throw Error(
                "A booking now conflicts with availability or another appointment. Review it in Calendar.",
              );
            if (!slot.exists)
              writes.push(() =>
                tx.set(slotRef, {
                  timeSlot: b.timeSlot,
                  bookingId: b.id,
                  createdAt: serverTimestamp(),
                }),
              );
          }
        }
      }
      const result = {
        kind: plan.kind,
        bookings,
        message:
          plan.kind === "cash"
            ? `${bookings.length === 1 ? bookings[0].name : bookings.length + " bookings"} marked paid in cash.`
            : plan.kind === "accept"
              ? `${bookings.length} booking${bookings.length === 1 ? "" : "s"} accepted.`
              : `Appointment created for ${bookings[0].name}.`,
      };
      for (const write of writes) write();
      tx.create(ref, {
        uid,
        kind: plan.kind,
        createdAt: serverTimestamp(),
        result,
        ...(plan.kind === "cash" ? { sheetSync: "pending" } : {}),
      });
      return result;
    });
    if (outcome.kind === "cash" && !outcome.replayed) {
      try {
        for (const b of outcome.bookings) await syncCash(b.id, idToken);
        await ref.update({ sheetSync: "requested" });
      } catch {
        outcome.warning =
          "Payment saved. Payment-sheet sync needs checking in Payments.";
      }
    }
    return outcome;
  }
  return { propose, apply };
}
