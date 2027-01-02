// Apple returns Brisbane wall times. UTC arithmetic keeps the displayed day
// independent of the browser's timezone, including across a year boundary.
const date = (d) => new Date(d + "T00:00:00Z");
const iso = (d) => d.toISOString().slice(0, 10);
export const shift = (d, n) => iso(new Date(+date(d) + n * 86400000));
const monday = (d) => (date(d).getUTCDay() + 6) % 7;
const fmt = (d, options) =>
  date(d).toLocaleDateString("en-AU", { timeZone: "UTC", ...options });
const monthName = (d) => fmt(d, { month: "long", year: "numeric" });
const weekday = (d) => fmt(d, { weekday: "long" });
const valid = (d) =>
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(+date(d)) &&
  iso(date(d)) === d;
const monthStart = (d) => d.slice(0, 7) + "-01";
const moveMonth = (d, n) => {
  const v = date(monthStart(d));
  v.setUTCMonth(v.getUTCMonth() + n);
  return iso(v);
};
export function calendarRange(day, view) {
  if (!valid(day) || !["day", "week", "month"].includes(view))
    throw Error("Choose a valid calendar date and view.");
  const start =
    view === "week"
      ? shift(day, -monday(day))
      : view === "month"
        ? monthStart(day)
        : day;
  return {
    day,
    view,
    start,
    days:
      view === "month"
        ? +shift(moveMonth(day, 1), -1).slice(-2)
        : view === "week"
          ? 7
          : 1,
  };
}
export function calendarRequest(text, today, previous) {
  const q = text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[?!.]+$/, "")
    .trim();
  const follow =
    previous === "calendar" &&
    /^(?:(?:and|what about|how about|show me) )?(?:(?:this|next|last) )?(?:today|tomorrow|yesterday|week|month|\w+day)$/.test(
      q,
    );
  if (
    !follow &&
    !/\b(?:calendar|agenda|my schedule|my events|whats on|what (?:do i have|have i got|i have) on)\b/.test(
      q,
    )
  )
    return;
  if (
    /\b(?:bookings?|appointments?|clients?|reminders?|tasks?|projects?|open|launch|app|add|edit|delete|cancel|move|change|create|put|save|remove|reschedule|send|block|set|make|book|find|search|availability|free|available|between|until|through|except|after|before|only|for .+ and|day after)\b/.test(
      q,
    )
  )
    return;
  // Leave filtered, compound and unusual requests to the organizer.
  const when = q
    .replace(/^(?:hey )?jarvis[, ]+/, "")
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/, "")
    .replace(
      /\b(?:show me|show|display|pull up|bring up|tell me|whats on|whats in|what is on|what do i have|what i have|what have i got|what about|how about|my|the|in|on|for|calendar|agenda|schedule|events|please|and)\b/g,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  let day = today,
    view = "day";
  if (!when && !/calendar|agenda|schedule|events/.test(q)) return;
  const named = when.match(/^([a-z]+)(?: (\d{4}))?$/);
  const month =
    named &&
    Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).find(
      (m) =>
        fmt("2027-" + m + "-01", { month: "long" }).toLowerCase() === named[1],
    );
  if (month) {
    const y =
      named[2] || Number(today.slice(0, 4)) + Number(month < today.slice(5, 7));
    day = y + "-" + month + "-01";
    view = "month";
  } else if (valid(when)) day = when;
  else if (/^(today|tomorrow|yesterday)$/.test(when))
    day = shift(today, when === "today" ? 0 : when === "tomorrow" ? 1 : -1);
  else if (/^(?:(this|next|last) )?(week|month)$/.test(when)) {
    view = when.endsWith("week") ? "week" : "month";
    const n = when.startsWith("next") ? 1 : when.startsWith("last") ? -1 : 0;
    day =
      view === "week" ? shift(today, 7 * n) : n ? moveMonth(today, n) : today;
  } else if (when) {
    const i = Array.from({ length: 7 }, (_, i) =>
      weekday(shift(today, i)).toLowerCase(),
    ).indexOf(when.replace(/^(this|next) /, ""));
    if (i < 0) return;
    day = shift(today, i + (when.startsWith("next ") && i === 0 ? 7 : 0));
  }
  return calendarRange(day, view);
}
const small =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const number = (n) =>
  small[n] ||
  [
    "",
    "",
    "twenty",
    "thirty",
    "forty",
    "fifty",
    "sixty",
    "seventy",
    "eighty",
    "ninety",
  ][Math.floor(n / 10)] + (n % 10 ? "-" + small[n % 10] : "");
const ordinal = (n) =>
  [
    "",
    "first",
    "second",
    "third",
    "fourth",
    "fifth",
    "sixth",
    "seventh",
    "eighth",
    "ninth",
    "tenth",
    "eleventh",
    "twelfth",
    "thirteenth",
    "fourteenth",
    "fifteenth",
    "sixteenth",
    "seventeenth",
    "eighteenth",
    "nineteenth",
    "twentieth",
  ][n] ||
  (n === 30 ? "thirtieth" : (n < 30 ? "twenty-" : "thirty-") + ordinal(n % 10));
const year = (y) =>
  y >= 2010 && y < 2100 ? "twenty " + number(y % 100) : String(y);
const spokenDate = (d) =>
  weekday(d) +
  ", the " +
  ordinal(+d.slice(-2)) +
  " of " +
  fmt(d, { month: "long" });
function clock(t, voice = false) {
  const [h, m] = t.split(":").map(Number);
  if (voice && !m && h % 12 === 0) return h === 12 ? "noon" : "midnight";
  const hour = h % 12 || 12;
  if (!voice)
    return (
      hour +
      (m ? ":" + String(m).padStart(2, "0") : "") +
      (h % 24 < 12 ? " am" : " pm")
    );
  return (
    number(hour) +
    (m ? (m < 10 ? " oh " : " ") + number(m) : "") +
    (h % 24 < 12 ? " a.m." : " p.m.")
  );
}
export function naturalSpeech(text) {
  return text
    .replace(/\b(\d{4}-\d\d-\d\d) (?=\d{1,2}:\d\d)/g, "$1, ")
    .replace(/\b(\d{4})-(\d\d)(?:-(\d\d))?(?![\w-])/g, (s, y, m, d) => {
      const day = y + "-" + m + "-" + (d || "01");
      return valid(day)
        ? (d ? spokenDate(day) : fmt(day, { month: "long" })) + " " + year(+y)
        : s;
    })
    .replace(
      /\b([01]?\d|2[0-3]):[0-5]\d\s*[–—-]\s*((?:[01]?\d|2[0-3]):[0-5]\d)\b/g,
      (s, h, end) =>
        clock(s.split(/[–—-]/)[0], true) + " to " + clock(end, true),
    )
    .replace(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b(?!:|\s*[ap]\.?m)/gi, (s) =>
      clock(s, true),
    );
}
const minutes = (t) => +t.slice(11, 13) * 60 + +t.slice(14, 16);
export function entries(events, d) {
  return events
    .filter((e) => e.start.slice(0, 10) <= d && e.end > d + " 00:00")
    .map((e) => ({
      ...e,
      from: e.start.slice(0, 10) < d ? 0 : minutes(e.start),
      to: e.end.slice(0, 10) > d ? 1440 : minutes(e.end),
    }))
    .sort((a, b) => a.from - b.from || b.to - a.to);
}
export function calendarBoard(range, events, today) {
  const { start, days, view } = range;
  const label =
    days === 1
      ? (start === today
          ? "Today is "
          : start === shift(today, 1)
            ? "Tomorrow is "
            : "") + spokenDate(start)
      : view === "month"
        ? naturalSpeech(start.slice(0, 7))
        : "From " +
          spokenDate(start) +
          " to " +
          spokenDate(shift(start, days - 1));
  const lines = [];
  for (let i = 0; i < days && lines.length < 6; i++) {
    const d = shift(start, i);
    const list = entries(events, d).filter((e) => !i || e.start.startsWith(d));
    for (const [index, e] of list.entries()) {
      const prefix = days > 1 && !index ? spokenDate(d) + ". " : "";
      const time =
        e.allDay === "yes"
          ? "all day"
          : (e.start.startsWith(d)
              ? "from " + clock(e.start.slice(11), true) + " "
              : "") +
            "until " +
            clock(e.end.slice(11), true) +
            (e.end.startsWith(d) ? "" : " on " + weekday(e.end.slice(0, 10)));
      const intro =
        e.allDay === "yes"
          ? ""
          : index &&
              days === 1 &&
              list[index - 1].allDay !== "yes" &&
              list[index - 1].to <= e.from
            ? "Then you’ve got "
            : "You’ve got ";
      lines.push(
        prefix + intro + e.title + " " + time + (time.endsWith(".") ? "" : "."),
      );
    }
  }
  const count = Math.min(5, lines.length);
  const summary =
    label +
    ". " +
    (!events.length
      ? "You have no events scheduled."
      : lines.slice(0, count).join(" ") +
        (events.length > count
          ? " And " + (events.length - count) + " more."
          : ""));
  return { topic: "calendar", ...range, events, today, title: label, summary };
}

function node(parent, tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text != null) el.textContent = text;
  parent.append(el);
  return el;
}
function button(parent, text, fn, label = text) {
  const el = node(parent, "button", "", text);
  el.type = "button";
  el.onclick = fn;
  el.setAttribute("aria-label", label);
  return el;
}
const short = (d) => fmt(d, { day: "numeric", month: "short" });
const stamp = (m) => Math.floor(m / 60) + ":" + (m % 60);
function layout(items) {
  let group = [],
    ends = [];
  function finish() {
    for (const e of group) e.columns = ends.length;
    group = [];
    ends = [];
  }
  for (const e of items) {
    if (ends.every((end) => end <= e.from)) finish();
    let lane = ends.findIndex((end) => end <= e.from);
    if (lane < 0) lane = ends.length;
    ends[lane] = e.to;
    e.lane = lane;
    group.push(e);
  }
  finish();
}
export function renderCalendar(root, board, navigate, back) {
  const { day, start, view, days, today, events } = board;
  root.hidden = false;
  root.replaceChildren();
  root.scrollTop = 0;
  const cal = node(root, "section", "cal");
  const head = node(cal, "div", "calHead");
  const label =
    view === "month"
      ? monthName(day)
      : days === 1
        ? fmt(day, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })
        : short(start) +
          " – " +
          short(shift(start, days - 1)) +
          " " +
          shift(start, days - 1).slice(0, 4);
  const title = node(head, "div", "calTitle");
  node(
    title,
    "small",
    "",
    day === today && days === 1
      ? "Today"
      : day === shift(today, 1) && days === 1
        ? "Tomorrow"
        : "Calendar",
  );
  node(title, "h2", "", label);
  const arrows = node(head, "div", "calSwitch");
  const move = (n) =>
    navigate(view === "month" ? moveMonth(day, n) : shift(day, n * days), view);
  button(arrows, "‹", () => move(-1), "Previous " + view);
  button(arrows, "Today", () => navigate(today, view));
  button(arrows, "›", () => move(1), "Next " + view);
  const tabs = node(head, "div", "calSwitch");
  for (const v of ["day", "week", "month"])
    button(tabs, v, () => navigate(day, v)).setAttribute(
      "aria-pressed",
      v === view,
    );
  if (back) button(head, "← Voice", back);
  function month(parent, mini) {
    const box = node(parent, "div", mini ? "calMini" : "calMonth");
    if (mini) button(box, monthName(day), () => navigate(day, "month"));
    const grid = node(box, "div", "calDates");
    for (const w of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
      node(grid, "small", "", mini ? w[0] : w);
    const first = monthStart(day),
      offset = monday(first);
    const size =
      Math.ceil((offset + +shift(moveMonth(day, 1), -1).slice(-2)) / 7) * 7;
    for (let i = 0; i < size; i++) {
      const d = shift(first, i - offset);
      const cell = button(
        grid,
        "",
        () => navigate(d, "day"),
        fmt(d, { dateStyle: "full" }),
      );
      if (d.slice(0, 7) !== day.slice(0, 7)) cell.className = "outside";
      if (d === today) cell.setAttribute("aria-current", "date");
      if (d === day) cell.classList.add("selected");
      node(cell, "span", "", +d.slice(-2));
      if (!mini && !cell.classList.contains("outside")) {
        const list = entries(events, d);
        for (const e of list.slice(0, 3))
          node(
            cell,
            "div",
            "calChip",
            (e.allDay === "yes" ? "" : clock(stamp(e.from)) + "  ") + e.title,
          );
        if (list.length > 3)
          node(cell, "div", "calMore", "+" + (list.length - 3) + " more");
      }
    }
  }
  if (view === "month") return month(cal, false);
  const body = node(cal, "div", "calBody");
  const dates = Array.from({ length: days }, (_, i) => shift(start, i));
  const lists = dates.map((d) => entries(events, d));
  const timed = lists.flat().filter((e) => e.allDay !== "yes");
  const low = Math.max(
    0,
    Math.min(7, ...timed.map((e) => Math.floor(e.from / 60) - 1)),
  );
  const high = Math.min(
    24,
    Math.max(17, ...timed.map((e) => Math.ceil(e.to / 60) + 1)),
  );
  const scroll = node(body, "div", "calScroll");
  const table = node(scroll, "div", "calTable");
  table.style.gridTemplateColumns =
    "70px repeat(" + days + ", minmax(" + (days === 1 ? 150 : 110) + "px,1fr))";
  if (days > 1) {
    node(table, "small", "", "AEST");
    for (const d of dates)
      button(
        table,
        fmt(d, { weekday: "short", day: "numeric", month: "short" }),
        () => navigate(d, "day"),
      );
  }
  node(table, "small", "calAll", "All day");
  for (const list of lists) {
    const row = node(table, "div", "calAll");
    for (const e of list.filter((e) => e.allDay === "yes"))
      node(row, "div", "calChip", e.title);
  }
  const axis = node(table, "div", "calAxis");
  axis.style.height = "max(" + (high - low) * 46 + "px, calc(100dvh - 335px))";
  for (let hour = low; hour < high; hour++) {
    const tick = node(axis, "span", "", clock(stamp(hour * 60)));
    tick.style.top = ((hour - low) * 100) / (high - low) + "%";
  }
  for (const list of lists) {
    const col = node(table, "div", "calCol");
    col.style.backgroundSize = "100% " + 100 / (high - low) + "%";
    const slots = list.filter((e) => e.allDay !== "yes");
    layout(slots);
    if (!slots.length)
      node(col, "p", "", list.length ? "No timed events" : "No events");
    for (const [i, e] of slots.entries()) {
      const block = node(col, "div", "calEvent tone" + (i % 3));
      const time = clock(stamp(e.from)) + " – " + clock(stamp(e.to));
      block.title = e.title + " · " + time + " · " + e.list;
      block.style.top = ((e.from / 60 - low) * 100) / (high - low) + "%";
      block.style.height = ((e.to - e.from) * 100) / 60 / (high - low) + "%";
      block.style.left = (e.lane * 100) / e.columns + "%";
      block.style.width = 100 / e.columns + "%";
      node(block, "strong", "", e.title);
      node(block, "span", "", time);
    }
  }
  if (days === 1) {
    const rail = node(body, "aside", "calRail");
    month(rail, true);
    node(
      rail,
      "small",
      "",
      events.length +
        " event" +
        (events.length === 1 ? "" : "s") +
        " · Brisbane time",
    );
    for (const e of lists[0]) {
      const row = node(rail, "div", "calRow");
      node(
        row,
        "span",
        "",
        e.allDay === "yes" ? "All day" : clock(stamp(e.from)),
      );
      node(row, "strong", "", e.title);
    }
  }
}
