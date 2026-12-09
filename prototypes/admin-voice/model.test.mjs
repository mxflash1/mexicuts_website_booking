import test from "node:test";
import assert from "node:assert/strict";
import { slotsFor, validatePlan, brisbaneDate, decode } from "./model.mjs";
const date = "2030-12-03";
const availability = {
  businessHours: {
    Tuesday: {
      enabled: true,
      startTime: "09:00",
      endTime: "12:00",
      slotDuration: 45,
    },
  },
  dateOverrides: {
    [date]: {
      enabled: true,
      startTime: "09:15",
      endTime: "12:00",
      slotDuration: 45,
    },
  },
};
test("Brisbane day handles UTC boundary", () =>
  assert.equal(brisbaneDate(new Date("2026-12-03T15:00:00Z")), "2026-12-04"));
test("dated hours, pending occupancy, lunch, and finish-by-closing apply", () => {
  const a = {
    ...availability,
    lunchBreak: { enabled: true, startTime: "10:30", endTime: "11:15" },
  };
  assert.deepEqual(
    slotsFor(date, a, [{ timeSlot: date + " 09:15 AM", status: "pending" }]),
    [],
  );
  assert.deepEqual(slotsFor(date, availability, []), [
    date + " 09:15 AM",
    date + " 10:00 AM",
    date + " 10:45 AM",
  ]);
});
test("closed override and full-day blocks produce no slots", () => {
  assert.deepEqual(
    slotsFor(
      date,
      { ...availability, dateOverrides: { [date]: { enabled: false } } },
      [],
    ),
    [],
  );
  assert.deepEqual(
    slotsFor(
      date,
      { ...availability, blockedDates: { [date]: { reason: "closed" } } },
      [],
    ),
    [],
  );
});
test("unknown booking and paid/nonpending actions rejected", () => {
  const data = {
    bookings: [{ id: "one", status: "approved", paymentStatus: "paid" }],
  };
  assert.throws(() =>
    validatePlan({ kind: "cash", bookingIds: ["missing"] }, data),
  );
  assert.throws(() =>
    validatePlan({ kind: "cash", bookingIds: ["one"] }, data),
  );
  assert.throws(() =>
    validatePlan({ kind: "accept", bookingIds: ["one"] }, data),
  );
});
test("preview validation never mutates live data", () => {
  const data = { bookings: [{ id: "one", status: "pending" }] };
  const before = JSON.stringify(data);
  const p = validatePlan({ kind: "accept", bookingIds: ["one", "one"] }, data);
  assert.equal(p.bookings.length, 1);
  assert.equal(JSON.stringify(data), before);
});
test("creation requires all details and available slot", () => {
  const data = { bookings: [], availability };
  const appointment = {
    name: "Test",
    phone: "0400000000",
    date,
    time: "09:15 AM",
    service: "Fade",
    price: 20,
  };
  assert.equal(
    validatePlan({ kind: "create", bookingIds: [], appointment }, data).kind,
    "create",
  );
  assert.throws(() =>
    validatePlan(
      {
        kind: "create",
        bookingIds: [],
        appointment: { ...appointment, time: "11:30 AM" },
      },
      data,
    ),
  );
  assert.throws(() =>
    validatePlan(
      {
        kind: "create",
        bookingIds: [],
        appointment: { ...appointment, phone: "" },
      },
      data,
    ),
  );
});
test("Firestore values decode without losing false or zero", () =>
  assert.deepEqual(
    decode({
      mapValue: {
        fields: {
          open: { booleanValue: false },
          price: { integerValue: "0" },
          list: { arrayValue: { values: [] } },
        },
      },
    }),
    { open: false, price: 0, list: [] },
  ));
