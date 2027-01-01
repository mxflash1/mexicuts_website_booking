import { dailyFocus } from "./brief-intent.js";
// The renderer only accepts data. Never run markup or code from a model or a note.
const dayAt = (day, offset) =>
  new Date(Date.parse(day + "T00:00Z") + offset * 86400000)
    .toISOString()
    .slice(0, 10);
const money = (n) => "$" + Number(n.toFixed(2));
export function range(q, day) {
  const monday = -((new Date(day).getUTCDay() + 6) % 7);
  let start = 0,
    count = 1;
  const date = q.match(/\b\d{4}-\d\d-\d\d\b/);
  if (date) return [date[0]];
  if (/next week/.test(q)) {
    start = monday + 7;
    count = 7;
  } else if (/last week/.test(q)) {
    start = monday - 7;
    count = 7;
  } else if (/this week/.test(q)) {
    start = monday;
    count = 7;
  } else if (/tomorrow/.test(q)) start = 1;
  else if (/yesterday/.test(q)) start = -1;
  else if (
    /(?:last|past|next) (?:7|seven|14|fourteen|30|thirty) days/.test(q)
  ) {
    count = /30|thirty/.test(q) ? 30 : /14|fourteen/.test(q) ? 14 : 7;
    start = q.includes("next") ? 0 : 1 - count;
  } else if (!/today/.test(q)) return null;
  return Array.from({ length: count }, (_, i) => dayAt(day, start + i));
}
export const visual = (q) =>
  /\b(?:dashboard|visuali[sz](?:e|ation)|chart|graph|hud|native view|breakdown)\b/i.test(
    q,
  );
export function localBoard(text, data, previous) {
  let q = text
    .toLowerCase()
    .trim()
    .replace(/^(?:hey )?jarvis[, ]+/, "");
  if (
    !data ||
    /\b(?:delete|cancel|book |move|send|write|accept|reject|approve|reschedule|type|click|publish|draft|launch|run on|add|mark|remind|create a booking)\b/.test(
      q,
    )
  )
    return;
  if (
    previous === "bookings" &&
    /^(?:and |how about |what about )?(?:tomorrow|yesterday|today|(?:last|next|this) week)[?.!]*$/.test(
      q,
    )
  )
    q = "show bookings " + q.replace(/^(?:and|how about|what about) /, "");
  if (
    !visual(q) &&
    !/^(?:show|open|display|bring up|list|what|how many|how much|give me|bookings|appointments|tasks|projects|tiktok)/.test(
      q,
    )
  )
    return;
  const { day, bookings, portfolio, tasks, tiktok } = data;
  const project = portfolio?.find(
    (p) =>
      p.title.length > 2 &&
      q.includes(p.title.toLowerCase()) &&
      (visual(q) || q.includes("project")),
  );
  if (
    project &&
    !/\b(?:compare|versus| vs |and|revenue|bookings|tasks)\b/.test(q)
  ) {
    return {
      topic: "project",
      title: project.title,
      summary: project.status || "Project overview",
      metrics: [],
      groups: [
        { title: "Next step", items: [project.next || "Not recorded"] },
        { title: "Blockers", items: [project.blockers || "None recorded"] },
        {
          title: "Change log",
          items: project.updates.map((u) => u.date + " · " + u.summary),
        },
      ],
      series: [],
    };
  }
  if (
    /^(?:(?:show|open|display|list)(?: me)? )?(?:all |my |the )*(?:projects|project dashboard)[?.!]*$/.test(
      q,
    ) &&
    portfolio
  ) {
    return {
      topic: "projects",
      title: "Project portfolio",
      summary: portfolio.length + " projects in Second Brain.",
      metrics: [],
      series: [],
      groups: portfolio.map((p) => ({
        title: p.title,
        items: [
          p.updates[0]?.summary || p.status || "No update recorded",
          p.next ? "Next · " + p.next : "",
        ].filter(Boolean),
      })),
    };
  }
  if (
    /^(?:(?:show|open|display|list)(?: me)? )?(?:all |my |the )*(?:tasks|task dashboard|work dashboard|to-do list)[?.!]*$/.test(
      q,
    )
  ) {
    const open = tasks.filter((t) => !t.done),
      done = tasks.filter((t) => t.done);
    return {
      topic: "tasks",
      title: "Task status",
      summary: open.length + " open tasks and " + done.length + " completed.",
      metrics: [
        ["Open", open.length],
        ["Completed", done.length],
      ],
      series: [],
      groups: [
        { title: "To do", items: open.map((t) => t.text) },
        { title: "Completed", items: done.map((t) => t.text) },
      ],
    };
  }
  if (
    /tiktok|tik tok/.test(q) &&
    tiktok &&
    !/compare|today|month|this week|yesterday|tomorrow|why|how can|should/.test(
      q,
    ) &&
    (visual(q) || /^show (?:me )?(?:my )?tik ?tok[?.!]*$/.test(q))
  ) {
    const { posts, scheduled, start, end } = tiktok;
    const metric =
      ["likes", "comments", "shares", "views"].find((m) => q.includes(m)) ||
      "views";
    const sorted = [...posts].sort((a, b) => b[metric] - a[metric]);
    return {
      topic: "social",
      title: "TikTok · " + metric,
      summary: start + " – " + end + " · " + posts.length + " published posts.",
      metrics: ["views", "likes", "comments", "shares"].map((k) => [
        k,
        posts.some((p) => p[k] == null)
          ? "–"
          : posts.reduce((n, p) => n + p[k], 0),
      ]),
      series: sorted
        .filter((p) => p[metric] != null)
        .map((p) => [p.title, p[metric]]),
      chart: metric + " by post",
      groups: [
        {
          title: "Scheduled",
          items: scheduled.map((p) => p.when.slice(0, 10) + " · " + p.title),
        },
      ],
    };
  }
  if (
    !/\b(bookings?|appointments?|revenue|sales|schedule|cuts|turnover)\b/.test(
      q,
    ) ||
    !bookings
  )
    return;
  if (!visual(q) && /^how (much|many)/.test(q) && !/(week|days)/.test(q))
    return;
  const dates = range(q, day);
  // Leave comparisons, filters and unusual intervals to the full question planner.
  if (
    !dates ||
    dates[0] < dayAt(day, -30) ||
    /\b(and|vs|versus|compare|excluding|only|paid|profit|before|after|between|from|who|why|next client|available|free|gaps?|cancelled|pending|best|average|per client|month|year)\b/.test(
      q,
    )
  )
    return;
  if (
    q.replace(
      /\d{4}-\d\d-\d\d|\b(please|show|me|my|a|the|all|of|as|in|for|display|bring|up|list|give|open|what|s|is|are|do|i|have|did|we|make|how|much|many|booked|approved|confirmed|total|bookings?|appointments?|revenue|sales|schedule|cuts|turnover|dashboard|chart|graph|breakdown|native|today|yesterday|tomorrow|this|last|next|week|past|days|seven|fourteen|thirty|7|14|30|about)\b|[\s,.?!’']/g,
      "",
    )
  )
    return;
  const rows = bookings.filter((b) => dates.includes(b.timeSlot.slice(0, 10)));
  const approved = rows.filter((b) => b.status === "approved"),
    pending = rows.filter((b) => b.status === "pending");
  const sales = /revenue|turnover|sales|how much/.test(q);
  const value = (arr) =>
    arr.reduce((sum, b) => sum + (Number.isFinite(b.price) ? b.price : 0), 0);
  const missing = approved.filter((b) => !Number.isFinite(b.price)).length;
  const interval =
    dates.length === 1 ? dates[0] : dates[0] + " – " + dates.at(-1);
  const byDate = dates.map((d) => [
    d,
    approved.filter((b) => b.timeSlot.startsWith(d)),
  ]);
  const services = [...new Set(approved.map((b) => b.service || "Other"))].map(
    (s) => [s, approved.filter((b) => (b.service || "Other") === s)],
  );
  return {
    topic: "bookings",
    title: (sales ? "Booked value" : "Bookings") + " · " + interval,
    summary:
      approved.length +
      " approved appointments, " +
      money(value(approved)) +
      " in booked value. " +
      (missing ? missing + " missing prices. " : "") +
      (sales ? "Payment status is unavailable." : ""),
    metrics: [
      ["Approved", approved.length],
      ["Pending", pending.length],
      ["Booked value", money(value(approved))],
      ["Services", services.length],
    ],
    chart:
      (sales ? "Booked value (AUD)" : "Approved appointments") +
      (dates.length > 1 ? " by date" : " by service"),
    series: (dates.length > 1 ? byDate : services).map(([key, items]) => [
      key,
      sales ? Number(value(items).toFixed(2)) : items.length,
    ]),
    groups: [
      {
        title: "Confirmed schedule",
        items: approved.map(
          (b) =>
            b.timeSlot +
            " · " +
            (b.service || "Appointment") +
            (sales && Number.isFinite(b.price) ? " · " + money(b.price) : ""),
        ),
      },
      {
        title: "Awaiting approval",
        items: pending.map(
          (b) => b.timeSlot + " · " + (b.service || "Appointment"),
        ),
      },
    ],
  };
}
export function paint(board, back, open) {
  const root = document.getElementById("focusBoard");
  root.scrollTop = 0;
  root.replaceChildren();
  root.hidden = !board;
  if (!board) return;
  function add(parent, tag, text, cls) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    el.textContent = text;
    parent.append(el);
    return el;
  }
  const header = add(root, "div", "", "focusTitle");
  const intro = add(header, "div", "");
  add(intro, "h2", board.title);
  add(intro, "p", board.summary);
  add(header, "button", "← Voice").onclick = back;
  if (board.metrics.length) {
    const strip = add(root, "div", "", "score");
    for (const [label, n] of board.metrics) {
      const card = add(strip, "div", "");
      add(card, "small", label);
      add(card, "b", n);
    }
  }
  if (board.days) {
    const timeline = add(root, "div", "", "weekLine");
    const max = Math.max(1, ...board.days.map((d) => d.count));
    for (const day of board.days) {
      const slot = add(timeline, "button", "");
      add(
        slot,
        "small",
        new Date(day.date + "T12:00Z").toLocaleDateString("en-AU", {
          weekday: "short",
          day: "numeric",
          timeZone: "UTC",
        }),
      );
      add(
        slot,
        "strong",
        day.count + " " + (day.count === 1 ? "event" : "events"),
      );
      add(slot, "i", "").style.width = (day.count * 100) / max + "%";
      slot.onclick = () => {
        const group = root.querySelector(".schedule");
        group.replaceChildren();
        add(group, "h3", day.date + " · AEST");
        for (const line of day.items.length
          ? day.items
          : ["No scheduled events"])
          add(group, "p", line);
        add(group, "button", "Show full week").onclick = () =>
          paint(board, back, open);
      };
    }
  }
  const content = add(root, "div", "", "panes");
  if (board.series.length) {
    const chart = add(content, "div", "", "plot");
    add(chart, "h3", board.chart);
    const max = Math.max(1, ...board.series.map((x) => Math.abs(x[1])));
    for (const [key, n] of board.series) {
      const row = add(chart, "div", "", "measure");
      add(row, "span", key);
      const bar = add(row, "div", "");
      add(bar, "i", "").style.width = (100 * Math.abs(n)) / max + "%";
      add(row, "b", n);
    }
  }
  for (const group of board.groups) {
    const box = add(content, "div", "", "details");
    add(box, "h3", group.title);
    if (group.schedule) box.classList.add("schedule");
    for (const [i, item] of (group.items.length
      ? group.items
      : ["None"]
    ).entries()) {
      const target = group.projects?.[i];
      if (target) {
        const row = add(box, "button", "", "projectLink");
        add(row, "strong", target.title + " ↗");
        add(row, "span", item.slice(target.title.length + 1));
        row.onclick = () => open(target);
      } else add(box, "p", item);
    }
    if (group.work)
      add(box, "button", "Review work ↗").onclick = () => open(null);
  }
}
export const priorities = (q) =>
  /^(?:(?:hey )?jarvis[, ]+)?(?:(?:please |can you |could you )?)(?:what(?:'s|’s| is) (?:up )?next(?: for me)?|what (?:do i need to|should i|do i have to|can i) (?:do|work on|focus on)(?: next| today| now)?|what(?:'s|’s| is) (?:on )?my (?:agenda|plate)(?: today)?|(?:show(?: me)?|bring up|list) (?:my |the )?(?:next steps|priorities|upcoming events|agenda|day|what(?:'s|’s| is) next)(?: today)?)[?.! ]*$/i.test(
    q,
  );
export function nextBoard(data, apple, now = new Date()) {
  const stamp = (s) => Date.parse(s.replace(" ", "T") + ":00+10:00");
  const dates = Array.from({ length: 7 }, (_, i) => dayAt(data.day, i));
  const todos = data.tasks.filter((x) => !x.done);
  const upcoming = (data.bookings || [])
    .filter(
      (b) => b.status === "approved" && dates.includes(b.timeSlot.slice(0, 10)),
    )
    .map((b) => {
      const [date, t, part] = b.timeSlot.split(" ");
      const [h, m] = t.split(":");
      return {
        when:
          date +
          " " +
          String((+h % 12) + (part.toUpperCase() === "PM" ? 12 : 0)).padStart(
            2,
            "0",
          ) +
          ":" +
          m,
        title: b.service || "Appointment",
      };
    })
    .filter((x) => stamp(x.when) >= +now);
  const calendar = (apple?.eventList || [])
    .filter((e) => e.allDay === "yes" || stamp(e.end) > +now)
    .map((e) => ({
      when: e.start,
      title: e.title,
      allDay: e.allDay === "yes",
    }));
  const events = [...calendar, ...upcoming].sort((a, b) =>
    a.when.localeCompare(b.when),
  );
  const reminders = (apple?.reminderList || [])
    .filter((r) => r.due && r.due.slice(0, 10) <= dates.at(-1))
    .sort((a, b) => a.due.localeCompare(b.due));
  const projects = (data.portfolio || [])
    .filter((p) => !/^archived|^completed?$/i.test(p.status || ""))
    .sort((a, b) => Number(!!b.next) - Number(!!a.next));
  const urgent = reminders.filter((r) => r.due.slice(0, 10) <= data.day);
  const first = urgent[0]?.title || todos[0]?.text || projects[0]?.next;
  const describe = (e) =>
    (e.when.startsWith(data.day) ? "Today" : e.when.slice(0, 10)) +
    " · " +
    (e.allDay ? "All day" : e.when.slice(11, 16)) +
    " · " +
    e.title;
  const missing = [
    !apple?.eventList && "Calendar",
    !apple?.reminderList && "Reminders",
    !data.bookings && "Bookings",
    !data.portfolio && "Projects",
    !data.inboxOnline && "Texts",
  ].filter(Boolean);
  return {
    topic: "next",
    title: "Up next",
    days: dates.map((date) => {
      const items = events.filter((e) => e.when.startsWith(date)).map(describe);
      return { date, items, count: items.length };
    }),
    summary: [
      first ? "First priority · " + first.replace(/[.!?]+$/, "") + "." : "",
      events[0]
        ? "Next on your schedule: " + describe(events[0])
        : "No upcoming events found in the next seven days.",
      missing.length ? missing.join(", ") + " unavailable." : "",
    ]
      .filter(Boolean)
      .join("  "),
    metrics: [
      ["Next 7 days", events.length],
      ["Open tasks", todos.length],
      ["Due or overdue", apple?.reminderList ? urgent.length : "–"],
      ["Projects", data.portfolio ? projects.length : "–"],
    ],
    series: [],
    groups: [
      {
        title: "Upcoming · 7 days",
        schedule: true,
        items: events.map(describe),
      },
      {
        title: "Actions & reminders",
        work: true,
        items: [
          ...urgent.map((r) => r.due + " · " + r.title),
          ...todos.map((t) => t.text),
          ...reminders.slice(urgent.length).map((r) => r.due + " · " + r.title),
          ...(data.requests || []).map((b) => "Review booking · " + b.timeSlot),
          ...data.messages.map(
            (m) => "Reply to " + (m.customerMatch || m.from),
          ),
        ],
      },
      {
        title: "Projects · next steps",
        projects,
        items: projects.map(
          (p) =>
            p.title +
            "\n" +
            (p.next ||
              p.updates[0]?.summary ||
              p.status ||
              "No next step recorded"),
        ),
      },
    ],
  };
}

// Easy lookups and actions should never wait for an analysis pass.
export function considerBoard(q, active) {
  if (
    /\b(?:send|delete|cancel|accept|approve|reject|reschedule|move|write|append|publish|draft|remind me|click|type|book me|add|launch|save|remember|mark|run on my|open .* on my mac)\b/i.test(
      q,
    )
  )
    return false;
  if (visual(q)) return true;
  if (
    active &&
    /^(?:and |what about|how about|compare|break (?:it|that) down|filter|group|sort|only|just |instead|now show|which of|show (?:only|just))/i.test(
      q,
    )
  )
    return true;
  return (
    /\b(?:compare|comparison|trend|versus|vs|break .*down|progress|performance|prioriti[sz]e|overview|analyse|analyze|busiest|slowest|most popular|summary|blockers|falling behind|on track|how (?:am i|are we|is .*?) doing|how busy|how .*perform|what needs (?:my )?attention)\b/i.test(
      q,
    ) ||
    (/\b(?:bookings|appointments|projects|posts|services|tasks|revenue|sales|tiktok|clients|events|schedule)\b/i.test(
      q,
    ) &&
      /\b(?:last|next|week|month|year|each|across|between|different|upcoming|which|all|by|over|recent|best|worst)\b/i.test(
        q,
      ))
  );
}
export function answerBoard(question, plan) {
  if (plan.actionId || plan.kind === "clarify" || plan.projects?.length) return;
  const lines = plan.message
    .split(/\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const rows = plan.bookings?.map((b) =>
    [b.timeSlot, b.name, b.service].filter(Boolean).join(" · "),
  );
  if (rows?.length >= 2)
    return {
      topic: "answer",
      title: question,
      summary: plan.message,
      metrics: [],
      series: [],
      groups: [{ title: "Appointments", items: rows }],
    };
  if (lines.length < 4) return;
  const groups = [];
  for (const line of lines) {
    if (/^(?:#{1,4} |\*\*.+\*\*$)|^[^:]{2,48}:$/.test(line))
      groups.push({ title: line.replace(/^[#* ]+|[:* ]+$/g, ""), items: [] });
    else {
      if (!groups.length) groups.push({ title: "Details", items: [] });
      groups.at(-1).items.push(line.replace(/^[-•] /, ""));
    }
  }
  return {
    topic: "answer",
    title: question,
    summary: "",
    metrics: [],
    series: [],
    groups,
  };
}

export function dailyBoard(record, apple, now = new Date()) {
  const base = nextBoard({ ...record, messages: [] }, apple, now);
  const stamp = new Date(record.compiledAt).toLocaleTimeString("en-AU", {
    timeZone: "Australia/Brisbane",
    hour: "numeric",
    minute: "2-digit",
  });
  const schedule = base.groups[0];
  schedule.title = "Today · " + stamp + " AEST";
  schedule.items = schedule.items.filter((x) => x.startsWith("Today"));
  if (!apple?.eventList && record.agenda) schedule.items.push(record.agenda);
  const work = base.groups[1];
  work.items = work.items.filter(
    (x) => !/^\d{4}-\d\d-\d\d/.test(x) || x.slice(0, 10) <= record.day,
  );
  const upcoming = schedule.items.length;
  const focus = dailyFocus(record, apple?.reminderList);
  const booked = schedule.items.find((line) => !line.includes(" · All day · "));
  const reviews = record.reviews || [];
  const headline = [
    reviews.length
      ? "Ready for review · " + reviews.map((r) => r.title).join(", ") + "."
      : "",
    focus.priority,
    // Keep customer names out of the spoken dashboard summary.
    record.brief?.split(" Next up is ")[0],
    booked && "Next on your schedule · " + booked,
    focus.clients,
    focus.projects[0],
  ]
    .filter(Boolean)
    .join("  ");
  return {
    topic: "daily",
    title: "Daily brief · " + record.day,
    summary: headline,
    metrics: [
      ["Coming up today", upcoming],
      ["Open tasks", record.tasks.filter((t) => !t.done).length],
      ["Review requests", record.requests?.length ?? "–"],
      ["Client texts", record.inboxOnline ? record.textCount : "–"],
    ],
    series: [],
    groups: [
      ...(reviews.length
        ? [
            {
              title: "Ready for review",
              items: reviews.map((r) => r.title + " · Open private draft"),
              projects: reviews.map((r) => ({
                title: r.title,
                reviewId: r.id,
              })),
            },
          ]
        : []),
      schedule,
      work,
      { title: "Project follow-up", items: focus.projects },
      {
        ...base.groups[2],
        items: base.groups[2].items.slice(0, 6),
        projects: base.groups[2].projects.slice(0, 6),
      },
      { title: "Shop", items: [record.brief, record.gap].filter(Boolean) },
      {
        title: "Studio jobs · all statuses",
        items: record.studio?.length
          ? record.studio
          : [record.studio ? "No Studio jobs." : "Studio jobs unavailable."],
      },
      {
        title: record.mailAt
          ? "Inbox · " +
            new Date(record.mailAt).toLocaleTimeString("en-AU", {
              timeZone: "Australia/Brisbane",
              hour: "numeric",
              minute: "2-digit",
            }) +
            " AEST"
          : "Inbox",
        items: record.mail?.split("\n") || ["Mail summary unavailable."],
      },
      {
        title: "Updates & availability",
        items: [
          !apple?.eventList && "Calendar unavailable",
          !apple?.reminderList && "Reminders unavailable",
          !record.portfolio && "Projects unavailable",
          record.social,
        ].filter(Boolean),
      },
    ].filter((g) => g.items.length || g === schedule || g === work),
  };
}
