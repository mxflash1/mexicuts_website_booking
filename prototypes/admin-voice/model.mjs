export function decode(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v || "doubleValue" in v)
    return Number(v.integerValue ?? v.doubleValue);
  if ("timestampValue" in v) return v.timestampValue;
  if (v.arrayValue) return (v.arrayValue.values || []).map(decode);
  if (v.mapValue)
    return Object.fromEntries(
      Object.entries(v.mapValue.fields || {}).map(([k, v]) => [k, decode(v)]),
    );
  return null;
}
export const brisbaneDate = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Brisbane",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
export function minutes(s) {
  const m = String(s).match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return NaN;
  let h = +m[1];
  if (m[3]) h = (h % 12) + (/pm/i.test(m[3]) ? 12 : 0);
  return h * 60 + +m[2];
}
export function slotsFor(date, availability, bookings, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || availability.blockedDates?.[date])
    return [];
  const day = new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    timeZone: "Australia/Brisbane",
  }).format(new Date(date + "T12:00:00+10:00"));
  const hours =
    availability.dateOverrides?.[date] ?? availability.businessHours?.[day];
  if (!hours?.enabled) return [];
  const duration = Number(hours.slotDuration || 45),
    end = minutes(hours.endTime),
    start = minutes(hours.startTime);
  if (!Number.isFinite(start) || !Number.isFinite(end) || duration < 5)
    return [];
  const blocked = [...(availability.blockedTimes?.[date] || [])];
  if (availability.lunchBreak?.enabled) blocked.push(availability.lunchBreak);
  const occupied = bookings.filter(
    (b) =>
      b.timeSlot?.startsWith(date) &&
      !["cancelled", "rejected"].includes(b.status),
  );
  const slots = [];
  for (let t = start; t + duration <= end; t += duration) {
    const h = Math.floor(t / 60),
      m = t % 60,
      label = `${String(h % 12 || 12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
    const timestamp = new Date(
      `${date}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+10:00`,
    ).getTime();
    if (timestamp <= now.getTime()) continue;
    if (
      blocked.some(
        (b) => t < minutes(b.endTime) && t + duration > minutes(b.startTime),
      )
    )
      continue;
    if (
      occupied.some((b) => {
        const bt = minutes(b.timeSlot.slice(11));
        return t < bt + duration && t + duration > bt;
      })
    )
      continue;
    slots.push(`${date} ${label}`);
  }
  return slots;
}
export function validatePlan(plan, data) {
  const ids = [...new Set(plan.bookingIds || [])];
  if (!["answer", "clarify", "cash", "accept", "create"].includes(plan.kind))
    throw Error("The helper returned an unsupported action. Please rephrase.");
  const selected = ids.map((id) => data.bookings.find((b) => b.id === id));
  if (selected.some((b) => !b))
    throw Error("A referenced booking is no longer available. Try again.");
  if (["cash", "accept"].includes(plan.kind)) {
    if (!selected.length) throw Error("Choose a booking first.");
    if (
      plan.kind === "cash" &&
      selected.some(
        (b) =>
          b.paymentStatus === "paid" ||
          !["approved", undefined, ""].includes(b.status),
      )
    )
      throw Error("Choose an approved, unpaid booking.");
    if (plan.kind === "accept" && selected.some((b) => b.status !== "pending"))
      throw Error("Only pending bookings can be accepted.");
  }
  if (plan.kind === "create") {
    const a = plan.appointment;
    if (
      !a?.name?.trim() ||
      !a?.phone?.trim() ||
      !a?.service?.trim() ||
      !Number.isFinite(a?.price) ||
      a.price <= 0
    )
      throw Error(
        "A name, phone, service and price are needed before confirming an appointment.",
      );
    const slots = slotsFor(a.date, data.availability, data.bookings);
    if (!slots.includes(`${a.date} ${a.time}`))
      throw Error(
        "That time is not available. Ask for available times on that date.",
      );
  }
  return { ...plan, bookingIds: ids, bookings: selected };
}

// Keep the authenticated admin snapshot and model context on the same allowlist.
export function voiceBooking(id, value) {
  return {
    id,
    name: value.name || "Unnamed booking",
    phone: typeof value.phone === "string" ? value.phone.trim() : "",
    timeSlot: value.timeSlot,
    status: value.status || "approved",
    ...(value.attendanceStatus ? {attendanceStatus:value.attendanceStatus} : {}),
    paymentStatus: value.paymentStatus || "unpaid",
    paymentMethod: value.paymentMethod || "pending",
    service: value.service || "",
    ...(Number(value.durationMinutes) > 0 ? { durationMinutes: Number(value.durationMinutes) } : {}),
    price: value.price ?? null,
  };
}
