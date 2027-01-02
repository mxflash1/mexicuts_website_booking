// Shared by dictation, typed commands and the private phone endpoint.
export function briefRequest(input) {
  const q = input
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:(?:hey|hi|okay|ok|morning|good morning) )?jarvis /, "")
    .replace(/^(?:hey|okay|ok|um|uh|so) /, "")
    .replace(
      /^(?:please )?(?:(?:can|could|will|would) (?:you|i) (?:please )?)?/,
      "",
    )
    .replace(/(?: please| thanks| jarvis| for me)+$/, "")
    .trim();
  if (
    /\b(?:don't|do not|never|stop|disable|cancel|send|email|forward|save|delete|write|edit|change|schedule|tomorrow|yesterday|last week|next week)\b/.test(
      q,
    )
  )
    return false;
  if (
    /^(?:what(?:'?s| is) (?:going on|happening) today|what (?:needs my attention|should i focus on) today|start my day|what does (?:my day|today) look like|what(?:'s| is) (?:my day|today) (?:looking )?like|what have i got (?:on )?today|what(?:'s| is) on today|brief me(?: (?:on |for )?(?:my day|the day|today))?)$/.test(
      q,
    )
  )
    return true;
  const request = q.replace(
    /^(?:i (?:want|need|would like)(?: to (?:see|hear|get))?|i'd like(?: to (?:see|hear|get))?|let me (?:see|hear)|let's (?:see|hear|do)|what(?:'s| is)(?: in)?|where(?:'s| is)|(?:show|open|load|read|play|give|tell|compile|display|get|have|see|hear|pull up|bring up|run through|take me through|walk me through)(?: me)?(?: up)?) /,
    "",
  );
  if (
    /\b(?:daily|morning|evening|today's|todays) brief(?:ing)?\b/.test(
      request,
    ) &&
    !/^(?:why|how (?:do|does|did)|when|who|explain|help|fix|debug|test)\b/.test(
      request,
    )
  )
    return true;
  return /^(?:(?:my|the|a|today's|todays|morning|evening|daily|day|personal|full|usual|quick|current|updated|latest|today) )*(?:brief(?:ing)?|daily (?:update|rundown|summary|overview|report)|morning update)(?: (?:for (?:today|the day|this morning|me)|today|now|again|out loud|on screen|dashboard|to me|right now|in a dashboard|on the dashboard|including .+|with .+))*$/.test(
    request,
  );
}

// Both the spoken and screen brief use the same private snapshot. Only the
// desktop may have structured reminders, so never infer a due date from prose.
export function dailyFocus(record, reminders = []) {
  const { day, portfolio, requests, textCount, inboxOnline } = record;
  const due = (reminders || [])
    .filter((r) => r.due && r.due.slice(0, 10) <= day && r.title)
    .sort((a, b) => a.due.localeCompare(b.due))[0];
  const task = record.tasks.find((t) => !t.done && t.text);
  const count = requests?.length;
  const clients = [
    inboxOnline
      ? textCount + " open client text" + (textCount === 1 ? "." : "s.")
      : "Texts unavailable.",
    count == null
      ? "Booking requests unavailable."
      : count +
        (count === 1
          ? " booking awaiting review."
          : " bookings awaiting review."),
  ].join(" ");
  const priority = due
    ? due.title + " (due " + due.due.slice(0, 10) + ")"
    : task?.text ||
      (count
        ? "Review booking requests"
        : inboxOnline && textCount
          ? "Check open client texts"
          : record.reviews?.length
            ? "Review " + record.reviews[0].title
            : "");
  const projects = [];
  const age = (p) =>
    (Date.parse(day) - Date.parse(p.updates?.[0]?.date)) / 86400000;
  const active = (portfolio || []).filter(
    (p) =>
      !/^(archived|complete|completed|paused|cancelled)$/i.test(
        p.status || "",
      ) && age(p) >= 0,
  );
  const next = active
    .filter((p) => p.next && age(p) < 14)
    .sort((a, b) => age(a) - age(b))[0];
  const first =
    record.followUps?.[0] ||
    priority ||
    (next && next.title + " · " + shortText(next.next));
  const recent = active
    .filter((p) => age(p) <= 1 && (p.next || p.updates[0].summary))
    .sort((a, b) => Number(!!b.next) - Number(!!a.next) || age(a) - age(b))[0];
  function shortText(s) {
    return s.length > 160 ? s.slice(0, 157).replace(/\s+\S*$/, "") + "…" : s;
  }
  if (recent && (record.followUps?.length || priority || recent !== next))
    projects.push(
      recent.title +
        (recent.next
          ? " · Next step · " + shortText(recent.next)
          : (age(recent) ? " · Yesterday · " : " · Today · ") +
            shortText(recent.updates[0].summary)),
    );
  const revisit = active
    .filter((p) => p.next && age(p) >= 14)
    .sort((a, b) => age(b) - age(a))[0];
  if (revisit)
    projects.push(
      "Still relevant? " +
        revisit.title +
        " · Last logged " +
        revisit.updates[0].date +
        " · " +
        shortText(revisit.next),
    );
  return {
    clients,
    projects,
    followUps:
      record.followUps === null
        ? ["Commitments unavailable."]
        : record.followUps || [],
    remaining:
      record.followUps === null
        ? "Commitments unavailable."
        : record.followUps?.length > 1
          ? record.followUps.length - 1 + " more due or overdue."
          : "",
    priority: first ? "First priority · " + first : "",
  };
}
