import test from "node:test";
import assert from "node:assert/strict";
import { jarvis } from "./jarvis.mjs";
import { voiceBooking, validatePlan } from "./model.mjs";

const today = "2030-12-03";
const client = (name, time, extra = {}) =>
  voiceBooking(name, {
    name,
    timeSlot: today + " " + time + " AM",
    price: 35,
    service: "Fade",
    ...extra,
  });
const data = {
  today,
  loadedAt: "2030-12-02T22:45:00Z",
  availability: {
    dateOverrides: {
      [today]: {
        enabled: true,
        startTime: "09:00",
        endTime: "13:00",
        slotDuration: 30,
      },
    },
  },
  bookings: [
    client("Alex", "09:00", { durationMinutes: 40 }),
    client("Ben", "09:40"),
    client("Cal", "10:30"),
    client("Dave", "11:00", { status: "pending" }),
    client("Ed", "11:30", { status: "cancelled" }),
  ],
};
function ask(q, d = data) {
  return validatePlan(jarvis(q, d), d);
}
test("briefing uses Brisbane date and separates pending from confirmed", () => {
  assert.match(
    ask("Hey Jarvis, how’s today looking?").message,
    /3 confirmed, \$105 .*1 pending/,
  );
  assert.match(ask("How's tomorrow looking?").message, /0 confirmed/);
  assert.deepEqual(ask("Who's next?").bookingIds, ["Alex"]);
});
test("gap absorbs overrun and leaves only unsent drafts", () => {
  const result = ask("I'm running 15 minutes behind.");
  assert.equal(result.kind, "answer");
  assert.deepEqual(result.bookingIds, ["Alex", "Ben"]);
  assert.match(result.drafts[1].text, /9:55 am/);
  assert.equal(result.actionId, undefined);
  assert.match(ask("25 mins late").message, /Check Dave/);
});
test("walk-ins respect stored duration, blocked days, lunch and pending holds", () => {
  assert.match(ask("Can I fit a 20 minute walk-in?").message, /10:10 am/);
  assert.match(ask("Can I fit a walk-in?").message, /11:30 am/);
  const d = structuredClone(data);
  d.availability.lunchBreak = {
    enabled: true,
    startTime: "11:30",
    endTime: "12:30",
  };
  assert.match(ask("30 minute break", d).message, /12:30 pm/);
  d.availability.blockedDates = { [today]: true };
  assert.match(ask("walk in", d).message, /can't verify/);
});
test("skip starts in the past and stop at protected time", () => {
  const d = structuredClone(data);
  d.loadedAt = "2030-12-02T23:15:00Z";
  d.availability.blockedTimes = {
    [today]: [{ startTime: "10:10", endTime: "10:30" }],
  };
  assert.deepEqual(ask("Who's next?", d).bookingIds, ["Ben"]);
  assert.equal(ask("15 minutes behind", d).drafts.length, 0);
  assert.match(ask("walk-in", d).message, /11:30 am/);
});
test("leave complex instructions and actions to the interpreter", () => {
  for (const q of [
    "Accept Alex",
    "Who's next and mark him paid",
    "I'm running 15 minutes late, text everyone",
    "yes",
  ])
    assert.equal(jarvis(q, data), null);
});
test("next client recalls recent service only with matching mobile and name", () => {
  const d = structuredClone(data);
  d.bookings[0].phone = "0400 000 000";
  const old = client("Alex", "09:00", {
    phone: "+61 400 000 000",
    service: "Trim",
    timeSlot: "2030-11-22 09:00 AM",
  });
  d.bookings.push(old);
  assert.match(ask("Who's next?", d).message, /was for Trim/);
  old.name = "Other";
  assert.doesNotMatch(ask("Who's next?", d).message, /Trim/);
});
