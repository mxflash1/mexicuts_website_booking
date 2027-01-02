import { verified, unverified } from "./readback.mjs";
import { minutes } from "../model.mjs";
import { FieldValue } from "@google-cloud/firestore";
import { GoogleAuth } from "google-auth-library";
import { homedir } from "node:os";
import { join } from "node:path";

function check(
  value,
  reason = "Records changed. Review the current booking again.",
) {
  if (!value) throw Object.assign(new Error(reason), { publicReason: reason });
}
const name = (s) =>
  String(s || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const phone = (s) =>
  String(s || "")
    .replace(/\D/g, "")
    .replace(/^61/, "0");
const same = (a, b) => a.exists && a.updateTime.isEqual(b.updateTime);
export const occurred = (slot, now = Date.now()) =>
  Date.parse(slot.slice(0, 10) + "T00:00:00+10:00") +
    minutes(slot.slice(11)) * 60000 <=
  now;
export const unsettled = (b, now) =>
  b.status === "approved" &&
  b.attendanceStatus !== "no-show" &&
  occurred(b.timeSlot, now) &&
  !(
    b.paymentStatus === "paid" &&
    b.paymentMethod &&
    b.paymentMethod !== "pending"
  );
const longDate = (date) =>
  date.toLocaleDateString("en-AU", {
    timeZone: "Australia/Brisbane",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
export function sheetRow(rows, b) {
  const day = longDate(new Date(b.timeSlot.slice(0, 10) + "T00:00:00+10:00"));
  const matches = rows.flatMap((r, i) =>
    r[0] === day && r[2] === b.name && !r[1] ? [i + 1] : [],
  );
  check(
    matches.length === 1,
    "No unique unpaid row in the payment sheet. Reconcile in Admin.",
  );
  return matches[0];
}
// Use the booking project's existing service identity. No credential or sheet contents leave this process.
async function paymentSheet(b, method, settle) {
  const auth = new GoogleAuth({
    keyFilename:
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      join(
        homedir(),
        ".config/firebase/matias_oliverac_outlook.com_application_default_credentials.json",
      ),
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  });
  const secret = async (key) =>
    Buffer.from(
      (
        await auth.request({
          url:
            "https://secretmanager.googleapis.com/v1/projects/mexicuts-booking/secrets/" +
            key +
            "/versions/latest:access",
          timeout: 8000,
        })
      ).data.payload.data,
      "base64",
    ).toString();
  const [credentials, id] = await Promise.all([
    secret("GOOGLE_SHEETS_CREDENTIALS"),
    secret("PAYMENT_SHEET_ID"),
  ]);
  const sheets = new GoogleAuth({
    credentials: JSON.parse(credentials),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const url =
    "https://sheets.googleapis.com/v4/spreadsheets/" +
    encodeURIComponent(id.trim()) +
    "/values";
  const read = async () =>
    (await sheets.request({ url: url + "/A:E", timeout: 8000 })).data.values ||
    [];
  const rows = await read(),
    index = sheetRow(rows, b);
  return async () => {
    const current = await read();
    check(
      sheetRow(current, b) === index &&
        JSON.stringify(rows[index - 1]) === JSON.stringify(current[index - 1]),
    );
    const data = [
      {
        range: "D" + index + ":E" + index,
        values: [[Number(b.price), method === "cash" ? "Cash" : "Card"]],
      },
    ];
    if (settle)
      data.push({ range: "B" + index, values: [[longDate(new Date())]] });
    await sheets.request({
      url: url + ":batchUpdate",
      method: "POST",
      data: { valueInputOption: "RAW", data },
      timeout: 10000,
      retry: false,
    });
    const saved = (await read())[index - 1];
    check(
      saved &&
        saved[0] === rows[index - 1][0] &&
        saved[2] === b.name &&
        Number(String(saved[3]).replace(/[$,]/g, "")) === Number(b.price) &&
        saved[4] === data[0].values[0][1] &&
        (!settle || saved[1] === data[1].values[0][0]),
    );
  };
}
async function guest(db, p) {
  const users = db.collection("users").where("accountStatus", "==", "approved");
  const matches = (await users.get()).docs.filter(
    (d) => name(d.data().name) === name(p.target),
  );
  check(
    name(p.target) && matches.length === 1,
    "Choose one approved client by full name.",
  );
  const user = matches[0],
    u = user.data(),
    local = phone(u.phone);
  check(/^0\d{9}$/.test(local), "Check the account phone in Admin.");
  const bookings = db.collection("bookings");
  const query = bookings.where("phone", "in", [
    ...new Set([u.phone, local, "61" + local.slice(1), "+61" + local.slice(1)]),
  ]);
  const filter = (s) =>
    s.docs.filter(
      (d) => !d.data().userId && name(d.data().name) === name(u.name),
    );
  const guests = filter(await query.get());
  check(
    guests.length > 0 && guests.length <= 100,
    "No unique matching guest history, or too many bookings. Review in Admin.",
  );
  return {
    message:
      "Only confirm if you verified " +
      u.name +
      " controls " +
      u.phone +
      ". Grant this account access to view, cancel and reschedule " +
      guests.length +
      " guest bookings?\n" +
      guests.map((d) => d.data().timeSlot).join("\n"),
    confirmLabel: "Verified · link bookings",
    run: async () => {
      await db.runTransaction(async (tx) => {
        const account = await tx.get(user.ref);
        check(same(account, user));
        const fresh = filter(await tx.get(query));
        check(
          fresh.length === guests.length &&
            fresh.every((d) => guests.some((g) => d.id === g.id && same(d, g))),
        );
        const owned = await tx.get(bookings.where("userId", "==", user.id));
        for (const d of fresh)
          tx.update(d.ref, {
            userId: user.id,
            linkedAt: FieldValue.serverTimestamp(),
          });
        tx.update(user.ref, { bookingCount: owned.size + fresh.length });
      });
      if (
        !(
          await Promise.all(
            guests.map((d) => verified(d.ref, { userId: user.id })),
          )
        ).every(Boolean)
      )
        return unverified;
      return "Linked " + guests.length + " guest bookings.";
    },
  };
}
function contactChange(p) {
  const patch = {};
  if (p.text?.trim()) {
    check(p.text.length <= 100 && !/[\r\n]/.test(p.text));
    patch.name = p.text.trim();
  }
  if (p.phone) {
    check(
      /^04\d{8}$/.test(phone(p.phone)),
      "Provide an Australian mobile number.",
    );
    patch.phone = phone(p.phone);
  }
  check(Object.keys(patch).length, "Specify the replacement name or number.");
  return patch;
}
const describe = (patch) =>
  Object.entries(patch)
    .map(([k, v]) => k + " → " + v)
    .join(" · ");
export const bookingKinds = [
  "editClient",
  "rejectClient",
  "editBookingContact",
  "bookingService",
  "bookingPrice",
  "rejectBooking",
  "cancelBooking",
  "noShow",
  "undoNoShow",
  "resetPayment",
  "paymentMethod",
  "recordPayment",
  "linkGuests",
];
export async function bookingAction(db, p, sheet = paymentSheet) {
  if (["rejectClient", "editClient"].includes(p.kind)) {
    const matches = (
      await db
        .collection("users")
        .select("phone", "name", "accountStatus", "admin")
        .get()
    ).docs.filter(
      (d) => name(p.target) && name(d.data().name) === name(p.target),
    );
    check(matches.length === 1, "Provide one unique full client name.");
    const user = matches[0],
      record = user.data(),
      reject = p.kind === "rejectClient";
    check(
      !record.admin && (!reject || record.accountStatus === "pending"),
      "Only pending clients can be rejected. Manage privileged accounts in Admin.",
    );
    const patch = reject ? { accountStatus: "rejected" } : contactChange(p);
    return {
      message:
        "Update account for " +
        record.name +
        " · " +
        record.phone +
        "?\n" +
        describe(patch),
      confirmLabel: reject ? "Reject signup" : "Edit account",
      run: async () => {
        await db.runTransaction(async (tx) => {
          check(same(await tx.get(user.ref), user));
          tx.update(user.ref, patch);
        });
        if (!(await verified(user.ref, patch))) return unverified;
        return "Saved account change in Admin.";
      },
    };
  }
  if (p.kind === "linkGuests") return guest(db, p);
  check(
    name(p.target) &&
      /^\d{4}-\d\d-\d\d$/.test(p.date) &&
      (!p.start || /^([01]\d|2[0-3]):[0-5]\d$/.test(p.start)),
    "Specify a client, date and optional 24-hour start.",
  );
  const q = db
    .collection("bookings")
    .where("timeSlot", ">=", p.date + " ")
    .where("timeSlot", "<=", p.date + "\uf8ff");
  const filter = (s) =>
    s.docs.filter(
      (d) =>
        name(d.data().name) === name(p.target) &&
        (!p.start || minutes(d.data().timeSlot.slice(11)) === minutes(p.start)),
    );
  const matches = filter(await q.get());
  check(
    matches.length === 1,
    "Choose one booking by exact name, day and time.",
  );
  const doc = matches[0],
    b = doc.data(),
    status = b.status || "approved";
  check(
    ["pending", "approved"].includes(status),
    "Review this booking status in Admin.",
  );
  const cancel = p.kind === "cancelBooking",
    payment = ["paymentMethod", "recordPayment"].includes(p.kind),
    settle = p.kind === "recordPayment";
  let fields,
    label,
    detail = "";
  if (p.kind === "editBookingContact") {
    fields = contactChange(p);
    label = "Edit booking contact";
    detail = describe(fields) + " · Does not change account ownership.";
  } else if (p.kind === "resetPayment") {
    check(
      status === "approved" &&
        b.paymentStatus !== "paid" &&
        ["cash", "card"].includes(b.paymentMethod),
      "Choose an unpaid appointment with a method.",
    );
    fields = { paymentMethod: "pending" };
    label = "Reset payment method";
    detail =
      b.paymentMethod + " → pending in Admin. The payment sheet is unchanged.";
  } else if (p.kind === "bookingService") {
    check(
      b.paymentStatus !== "paid" &&
        ["Fade", "Trim", "Fade + Trim"].includes(p.service),
      "Choose Fade, Trim or Fade + Trim for an unpaid booking.",
    );
    fields = { service: p.service };
    label = "Change booking service";
    detail =
      (b.service || "Unspecified") +
      " → " +
      p.service +
      ". Price and duration stay unchanged.";
  } else if (p.kind === "bookingPrice") {
    check(
      b.paymentStatus !== "paid" &&
        /^\d{1,4}(?:\.\d{1,2})?$/.test(p.price) &&
        Number(p.price) > 0,
      "Use a positive amount on an unpaid booking.",
    );
    fields = { price: Number(p.price) };
    label = "Change booking price";
    detail =
      "$" +
      b.price +
      " → $" +
      fields.price +
      ". Sheet amount updates at payment.";
  } else if (p.kind === "rejectBooking") {
    check(
      status === "pending" && b.paymentStatus !== "paid",
      "Choose an unpaid pending booking.",
    );
    fields = { status: "rejected" };
    label = "Reject booking";
    detail =
      "Changes the pending status to rejected. This does not delete the booking.";
  } else if (cancel) {
    check(
      b.paymentStatus !== "paid" && !occurred(b.timeSlot),
      "Review paid or past cancellations in Admin.",
    );
    label = "Cancel booking";
    detail =
      "This deletes the booking, frees the slot and triggers Admin cancellation processing including email.";
  } else {
    check(
      status === "approved" && occurred(b.timeSlot),
      "Choose an approved appointment that has started.",
    );
    if (payment) {
      check(
        ["cash", "card"].includes(p.text) &&
          b.paymentStatus !== "paid" &&
          b.attendanceStatus !== "no-show" &&
          b.price != null &&
          Number.isFinite(+b.price) &&
          +b.price > 0,
        "Check the amount, attendance and payment status. Specify cash or card.",
      );
      fields = {
        paymentMethod: p.text,
        ...(settle
          ? {
              paymentStatus: "paid",
              paymentConfirmedAt: FieldValue.serverTimestamp(),
            }
          : {}),
      };
      label = settle ? "Record payment" : "Set method only";
      detail =
        (settle ? "Confirm payment received" : "Leave unpaid") +
        " · $" +
        b.price +
        " · " +
        p.text +
        ". Updates Admin and the payment sheet. No charge is made.";
    } else {
      const undo = p.kind === "undoNoShow";
      check(
        (undo || p.kind === "noShow") &&
          undo === (b.attendanceStatus === "no-show"),
        "Check the current attendance status.",
      );
      fields = undo
        ? { attendanceStatus: b.attendanceBeforeNoShow ?? null }
        : {
            attendanceStatus: "no-show",
            attendanceBeforeNoShow: b.attendanceStatus ?? null,
          };
      label = undo ? "Undo no-show" : "Mark no-show";
    }
  }
  return {
    message: [
      label +
        " · " +
        b.name +
        " · " +
        b.timeSlot +
        " · " +
        (b.service || "booking") +
        "?",
      detail,
    ]
      .filter(Boolean)
      .join("\n"),
    confirmLabel: label,
    run: async () => {
      let sync;
      if (payment)
        try {
          sync = await sheet(b, p.text, settle);
        } catch {
          return "Payment sheet unavailable or ambiguous. Nothing changed. Check Admin.";
        }
      await db.runTransaction(async (tx) => {
        const fresh = filter(await tx.get(q));
        check(
          fresh.length === 1 && fresh[0].id === doc.id && same(fresh[0], doc),
        );
        if (cancel) {
          check(!occurred(b.timeSlot));
          tx.delete(doc.ref);
        } else tx.update(doc.ref, fields);
      });
      if (sync)
        try {
          await sync();
        } catch {
          return "Saved in Admin. Sheet sync unverified. Reconcile in Payments before retrying.";
        }
      if (!(await verified(doc.ref, cancel ? null : fields))) return unverified;
      return label + " · saved in Admin.";
    },
  };
}
