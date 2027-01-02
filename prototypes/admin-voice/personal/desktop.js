const $ = (id) => document.getElementById(id);
const timeZone = "Australia/Brisbane";
const fmt = (date, options) =>
  date.toLocaleString("en-AU", { timeZone, ...options });
export function morning(now = new Date()) {
  const hour = Number(fmt(now, { hour: "2-digit", hourCycle: "h23" }));
  return hour >= 5 && hour < 12
    ? fmt(now, { day: "numeric", month: "numeric", year: "numeric" })
    : "";
}
function dial(n, total, label, color, radar) {
  const arc = (r, w, len, gap, angle, c, opacity = 1) =>
    `<circle r="${r}" fill="none" stroke="${c}" opacity="${opacity}" stroke-width="${w}" stroke-dasharray="${len} ${gap}" transform="rotate(${angle})"/>`;
  const ratio = total ? n / total : 0;
  return `<svg viewBox="-134 -134 268 268" aria-label="${n} ${label}" role="img"><g stroke="#205564" fill="none">
 <path d="M-134 0H134M0 -134V134M-90 -90L90 90M90 -90L-90 90" opacity=".7"/>
 ${arc(125, 1, 188, 8, 2, color, 0.48)}${arc(121, 3, 65, 125, 12, color, 0.83)}
 ${arc(114, 8, 1.1, 3.88, -90, color, 0.55)}
 ${arc(106, 2, 102, 9, 3, color, 0.4)}
 ${arc(98, 8, 608, 20, -90, "#123b49")}
 ${ratio ? arc(98, 8, 615 * ratio, 616, -90, color) : ""}
 ${arc(98, 10, 1, 14.4, -90, "#061b25")}
 ${arc(88, 1, 84, 8, 13, color, 0.7)}
 ${radar ? Array.from({ length: 24 }, (_, i) => `<path transform="rotate(${i * 15})" d="M0 -54V-84"/>`).join("") : arc(78, 11, 2, 2.08, 0, color, 0.7)}
 ${arc(72, 1, 460, 0, 0, color, 0.45)}${arc(62, 3, 91, 7, -87, color, 0.65)}
 <circle r="55" fill="#071b25" stroke="${color}"/></g>
 <text y="5" text-anchor="middle" fill="#f0fcff" font-size="35" font-weight="500">${n}</text>
 <text y="23" text-anchor="middle" fill="${color}" font-size="8" letter-spacing="1.2">${label}</text></svg>`;
}
export function desktop({
  bridge,
  ask,
  orb,
  close,
  projects,
  work,
  brief,
  refresh,
}) {
  document.body.classList.add("desktop");
  const hud = document.createElement("div");
  hud.id = "hud";
  hud.innerHTML = `<div class="top"><button id="voiceHome" aria-label="Voice home"><strong><i></i>JARVIS</strong></button><button id="home">Overview</button><button id="showProjects">Projects</button><button id="showWork">Work</button><button id="briefing">Briefing</button><span id="clock"></span><button id="sync" title="Refresh" aria-label="Refresh">↻</button><button id="shrink" aria-label="Collapse to corner" title="Collapse to corner · Esc"><svg viewBox="0 0 24 24" width="20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 10h7V3m11 11h-7v7M4 4l6 6m4 4 6 6"/></svg></button></div>
 <div class="grid"><div class="rail"><h3>Projects <small id="projectCount"></small></h3><div id="projectFeed">Syncing…</div></div>
 <div class="centre"><div class="metrics"></div><div class="dials"><button id="tasksDial"></button><button id="bookDial"></button></div><div class="activity"><h3>Booking activity <small>Approved · past 14 days</small></h3><div id="bars"></div></div></div>
 <div class="rail"><h3>Agenda <small>AEST</small></h3><div id="agenda">Syncing…</div><h3>Needs attention</h3><div id="attention"></div></div></div>
 <div id="focusBoard" hidden></div><div id="dock"><button id="talk" aria-label="Talk to Jarvis"><svg width="28" height="26" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 11v4m5-9v14m6-18v22m6-16v10m5-7v4"/></svg></button></div>`;
  document.body.prepend(hud);
  hud.insertBefore($("launcher"), $("dock"));
  $("voiceHome").onclick = () => ask("Back to voice", false);
  $("dock").append($("compose"), $("endVoice"));
  $("compose").hidden = false;
  $("message").placeholder = "Ask Jarvis or give a command…";
  let list = [];
  const clock = () => {
    $("clock").textContent =
      fmt(new Date(), {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }) + " AEST";
  };
  clock();
  setInterval(clock, 1000);
  $("shrink").onclick = () => bridge.postMessage("corner");
  $("home").onclick = () => ask("Show dashboard", false);
  $("showProjects").onclick = () => {
    close();
    ask("Show my projects", false);
  };
  $("showWork").onclick = () => {
    close();
    work(true);
  };
  $("briefing").onclick = brief;
  $("talk").onclick = () => orb.click();
  $("sync").onclick = refresh;
  for (const id of ["reply", "queue"]) {
    const x = document.createElement("button");
    x.className = "closeHud";
    x.textContent = "×";
    x.ariaLabel = "Close";
    x.onclick = close;
    $(id).prepend(x);
  }
  function row(id, title, detail, onclick) {
    const b = document.createElement("button"),
      s = document.createElement("small");
    b.append(document.createTextNode(title));
    s.textContent = detail;
    b.append(s);
    b.onclick = onclick;
    $(id).append(b);
  }
  return function update(data) {
    const { bookings, day, portfolio } = data;
    list = portfolio || [];
    $("projectCount").textContent = portfolio ? list.length : "Offline";
    $("projectFeed").replaceChildren();
    for (const p of list)
      row(
        "projectFeed",
        p.title,
        p.updates[0]?.date || p.status || "Overview",
        () => {
          close();
          projects([p], p.title);
        },
      );
    const todo = data.tasks.filter((x) => !x.done),
      pending = data.requests || [];
    const approved = (bookings || []).filter((x) => x.status === "approved");
    const schedule = approved.filter((x) => x.timeSlot.startsWith(day));
    const all =
      schedule.length +
      pending.filter((x) => x.timeSlot.startsWith(day)).length;
    const metrics = hud.querySelector(".metrics");
    metrics.replaceChildren();
    for (const [label, n, fn] of [
      ["Open tasks", todo.length, $("showWork").onclick],
      [
        "Client texts",
        data.inboxOnline ? data.messages.length : "–",
        $("showWork").onclick,
      ],
      ["Requests", data.requests ? pending.length : "–", $("showWork").onclick],
      [
        "Today",
        bookings ? schedule.length : "–",
        () => ask("Show today's bookings", false),
      ],
    ]) {
      const b = document.createElement("button");
      b.innerHTML = "<small>" + label + "</small><b>" + n + "</b>";
      b.onclick = fn;
      metrics.append(b);
    }
    $("tasksDial").innerHTML =
      dial(
        data.tasks.length - todo.length,
        data.tasks.length,
        "COMPLETED",
        "#38e4f5",
        false,
      ) +
      "Tasks complete · " +
      data.tasks.length +
      " total";
    $("bookDial").innerHTML =
      dial(bookings ? schedule.length : "–", all, "APPROVED", "#5ce3bd", true) +
      "Booked today · " +
      (bookings ? all : "–") +
      " total";
    $("tasksDial").onclick = $("showWork").onclick;
    $("bookDial").onclick = () => ask("Show today's bookings", false);
    $("agenda").replaceChildren();
    $("attention").replaceChildren();
    const next = approved
      .filter((b) => b.timeSlot.slice(0, 10) >= day)
      .slice(0, 16);
    for (const b of next)
      row(
        "agenda",
        b.service || "Appointment",
        (b.timeSlot.startsWith(day) ? "Today" : b.timeSlot.slice(5, 10)) +
          " · " +
          b.timeSlot.slice(11),
        () => ask("Show bookings for " + b.timeSlot.slice(0, 10), false),
      );
    if (!next.length)
      $("agenda").textContent = bookings
        ? "No upcoming bookings"
        : "Bookings unavailable";
    for (const title of [
      ...pending.map((b) => "Review · " + b.timeSlot),
      ...data.messages.map((m) => "Text · " + m.from),
      ...todo.map((t) => t.text),
    ])
      row("attention", title, "Open work ↗", $("showWork").onclick);
    if (!$("attention").childElementCount)
      $("attention").textContent =
        data.inboxOnline && data.requests
          ? "All clear"
          : "Some sources unavailable";
    const bars = $("bars");
    bars.replaceChildren();
    if (!bookings) {
      bars.textContent = "Bookings unavailable";
      return;
    }
    const series = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.parse(day + "T00:00Z") - (13 - i) * 86400000)
        .toISOString()
        .slice(0, 10);
      return [d, approved.filter((x) => x.timeSlot.startsWith(d)).length];
    });
    const max = Math.max(1, ...series.map((x) => x[1]));
    for (const [date, n] of series) {
      const b = document.createElement("button");
      b.title = date + " · " + n + " approved";
      b.innerHTML = `<span>${n}</span><i></i><small>${date.slice(8)}</small>`;
      b.querySelector("i").style.height = (n / max) * 66 + "%";
      b.onclick = () => ask("Show bookings for " + date, false);
      bars.append(b);
    }
  };
}
