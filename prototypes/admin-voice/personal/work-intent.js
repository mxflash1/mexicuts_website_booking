function metricoolIntent(text, history) {
  const topic =
    /\b(?:metricool|scheduled posts?|post library|library posts?|brand tags?|trial reels?)\b/i;
  return (
    topic.test(text) ||
    (/\b(?:reschedule|move|schedule|change|update|delete|send for review|tag|publish|share|pin|unpin|hide|unhide|comments?|commenting|turn on|turn off|yes|confirm)\b/i.test(
      text,
    ) &&
      (/\b(?:reels?|instagram|tik[ -]?tok|posts?)\b/i.test(text) ||
        history.slice(-4).some((m) => topic.test(m.text))))
  );
}

// Only a fast lane. Actual tool choice and validation happen on the server.
export function workIntent(text, history = []) {
  if (updateRequest(reviewRequest(text, history))) return true;
  if (
    /\b(?:(?:retry|resume|cancel|stop|show|check) (?:the |my |current |last |latest |this |background )*jobs?|background jobs?|job status|check progress|show jobs|retry (?:the |my )?job|cancel (?:the |my )?job|stop (?:the |my )?job|resume (?:the |my )?job|are you done|what are you working on|how(?:’s|'s| is) (?:it|that) going|give yourself|your own code|jarvis(?:’s|'s)? (?:code|source|behaviour|capabilities)|(?:change|edit|fix|update|improve|extend|modify|implement|patch|upgrade) .{0,50}(?:jarvis|code|yourself|your |worker|workflow)|go ahead|do it|do that|carry on|keep going)\b/i.test(
      text,
    )
  )
    return true;
  if (
    /^(?:(?:hey )?jarvis[, ]+)?(?:create|make|save|write|draft|add|edit|update) (?:a |an |the )?(?:booking|appointment|reminder|calendar event|studio idea|reply to|message to)\b/i.test(
      text.trim(),
    )
  )
    return false;
  if (/^(?:do not|don['’]t|never|stop|cancel|avoid)\b/i.test(text.trim()))
    return false;
  if (metricoolIntent(text, history)) return true;
  if (
    /\b(?:open saved build|saved builds?|saved work|jarvis work|last build|latest build|second brain|obsidian notes?|vault|remember that|capture this)\b/i.test(
      text,
    )
  )
    return true;
  if (
    /\b(?:create|build|make|prepare|generate|design|draft|prototype|produce|develop|write|put together|work on|start building|save|remember|capture|render|revise|redo|turn .+ into|mock up|include .+ in|add .+ to .+brief|bring .+ to .+brief|put .+ in .+brief)\b/i.test(
      text,
    )
  )
    return true;
  if (
    /\b(?:it|that|this|one|those|go ahead|do it|do that|carry on|keep going|continue|first|second|third|again)\b/i.test(
      text,
    ) &&
    history
      .slice(-4)
      .some((m) =>
        /\b(?:reels?|prototype|build|draft|saved|report|design|second brain|website)\b/i.test(
          m.text,
        ),
      )
  )
    return true;
  return /\b(?:read.only|write access|what did you save|what.+(?:saved|ready) for review|test cut|test reel|review cut|private cut|saved reel|my draft|jarvis builds|what can you (?:write|save|build))\b/i.test(
    text,
  );
}

// A named automation is a saved code update, not a request to post a Reel.
export function mondayMaker(message) {
  return /\b(?:monday|weekly)[ -]+reels?[ -]+(?:maker|automation|generator)\b/i.test(message);
}

// Resolve only an immediate, explicit review/activation follow-up. This text is
// used for looking up the saved patch only, never for executing an action.
export function reviewRequest(text, history = []) {
  if (/^(?:(?:hey )?jarvis[, ]+)?(?:(?:can|could|would) you )?(?:please )?(?:(?:turn|switch) (?:it|that|this) on|(?:activate|install|enable|start|review|deploy) (?:it|that|this))(?: please| now)?[.!?]*$/i.test(text.trim()) &&
      history.slice(-2).some(m => mondayMaker(m.text)))
    return "Review Monday Reels Maker";
  return text;
}

// Requests to apply existing work go to review. This never grants installation.
export function updateRequest(message) {
  const q = message
    .toLowerCase()
    .trim()
    .replace(/[’]/g, "'")
    .replace(/\bmondya\b/g, "monday")
    .replace(/\bimplewment\b/g, "implement");
  if (
    /\b(?:don't|do not|never|stop|cancel|avoid|without|why|how do|what if)\b/.test(
      q,
    )
  )
    return false;
  if (mondayMaker(q) &&
      /\b(?:activate|enable|install|deploy|start|switch on|turn on|set up|review|launch|run automatically|get .+ running|turn .+ on|switch .+ on)\b/.test(q) &&
      !/\b(?:publish|post now|reject|delete|disable|turn off|deactivate)\b/.test(q))
    return true;
  if (/^review saved update \d{13}-[a-f0-9-]{36}$/.test(q)) return true;
  if (
    /\b(?:review|approve)\b/.test(q) &&
    !/\b(?:changes|patch|update|install|deployment|upgrade|improvements)\b/.test(
      q,
    )
  )
    return false;
  const action =
    /\b(?:implement|apply|install|activate|enable|turn on|deploy|roll out|put live|approve|review|go live with|put in place|make live|commit and deploy)\b/.test(
      q,
    );
  return (
    action &&
    ((/\b(?:reels?|reel automation)\b/.test(q) &&
      /\b(?:monday|weekly|automation|changes?|updates?|patch|workflow|calendar)\b/.test(
        q,
      )) ||
      /\b(?:patch|upgrade|installation|(?:pending|ready|saved|jarvis|those|these|the|that|this|latest|your) (?:code |source |jarvis )?(?:changes|update|improvements|build))\b/.test(
        q,
      ) ||
      /\b(?:install|apply|implement|deploy|activate|approve) (?:it|that|this|them|those)[.!?]*$/.test(
        q,
      ))
  );
}

export function matchingUpdates(message, jobs, workId) {
  if (!updateRequest(message)) return [];
  const ready = jobs.filter((j) => j.type === "code" && j.state === "ready");
  const explicit = message.match(
    /^review saved update (\d{13}-[a-f0-9-]{36})$/i,
  );
  if (explicit) return ready.filter((j) => j.id === explicit[1]);
  const norm = (s) =>
    s
      .toLowerCase()
      .replace(/\bmondya\b/g, "monday")
      .replace(/\breels\b/g, "reel");
  const words = norm(message).match(/[a-z0-9]+/g) || [];
  const reel = words.includes("reel");
  const matches = ready.filter(
    (j) => {
      const goal = norm(j.goal || "");
      if (mondayMaker(message))
        return /\breel\b/.test(goal) && /\b(?:monday|weekly)\b/.test(goal) &&
          /\b(?:automation|automate|automatically|maker|generator|every monday)\b/.test(goal);
      return !reel || /\breel\b/.test(goal);
    },
  );
  if (!reel && workId) {
    const linked = matches.filter((j) =>
      j.outputs?.some((x) => x.id === workId),
    );
    if (linked.length) return linked;
  }
  if (matches.length < 2) return matches;
  const scores = matches.map(
    (j) =>
      words.filter(
        (w) =>
          w.length > 3 &&
          norm(j.goal || "")
            .split(/\W+/)
            .includes(w),
      ).length,
  );
  return matches.filter((_, i) => scores[i] === Math.max(...scores));
}

// Both clients and the gateway use this decision. The gateway always recomputes
// it from the authenticated request. Never accept a client-supplied tool choice.
export function conversationRoute(text, history = []) {
  const q = text
    .trim()
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/^(?:hey )?jarvis[, ]+/, "")
    .replace(/^(?:please )?(?:(?:can|could|would) you (?:please )?)?/, "");
  const recall =
    /^(?:(?:tell me |remind me |do you remember |remember )?(?:what|why|when|where|how|which|who)\b.*\b(?:decid\w*|agreed?|chose|choose|discuss\w*|talked|said|planned|settled?|concluded?|left off|leave off|worked on|wrote|noted|saved in|notes? (?:say|about)|remember|know about|we say|i say|you say)\b|(?:recall|do you remember|remind me (?:of|about) (?:our|the previous)|summari[sz]e (?:our|my) (?:notes|decisions|discussion))\b)/.test(
      q,
    );
  if (
    recall ||
    (/^(?:and |what about |how about |why |what else|did (?:we|i) |which (?:one|of those)|was (?:it|that) )/.test(
      q,
    ) &&
      !/\b(?:now|today|tomorrow|send|publish|install|approve|book|delete|cancel|save|write|create|add|update|remind|schedule)\b/.test(
        q,
      ) &&
      history
        .findLast((m) => m.role === "user")
        ?.text.match(
          /\b(?:decid\w*|discussed|agreed|chose|recall|left off)\b/i,
        ))
  )
    return "recall";
  if (
    /^(?:yes(?: please)?|no|confirm(?: send)?|cancel|(?:my |weekly |mexicuts )?(?:reel ideas|video ideas|reel briefing|weekly reels))[.!?]*$/.test(
      q,
    ) ||
    /^(?:add (?:a )?task|complete task|append|send|reply|book|reschedule|accept|approve|reject|remind me|mark|block|unblock)\b/.test(
      q,
    )
  )
    return "specialist";
  if (
    /^(?:(?:show|list|read|check)(?: me)? )?(?:my |the )?(?:open )?(?:tasks|to[ -]?do list|work list|outstanding work|projects|next booking|next client|briefing|daily brief|morning brief)[?.!]*$/.test(
      q,
    )
  )
    return "specialist";
  if (
    workIntent(text, history) ||
    /^(?:fix|implement|improve|refactor|repair|debug|code|finish|continue building|start making|put together)\b/.test(
      q,
    )
  )
    return "work";
  // Reserve concrete device and live-data requests for their authorised tools.
  // Time words, "brief" and "tasks" alone are not evidence of a shop request.
  if (
    /^(?:open\b|launch\b|download\b|install\b|run |search |what time |what day |what(?:'s| is) (?:the )?(?:time|date)|what do i need to do|what(?:'s| is) (?:still )?(?:outstanding|pending|on my (?:plate|list)|left to do))/.test(
      q,
    ) ||
    /\b(?:files?|folders?|downloads|desktop|documents|applications|gmail|outlook|inbox|e-?mails?|texts?|i?messages?|dms?|calendar|reminders?|finder|macbook|my mac|bookings?|appointments?|clients?|payments?|revenue|availability|tiktok|instagram|studio|admin|metricool|portfolio|reels?|weekly hours|blocked dates|business hours|cash|next client)\b/.test(
      q,
    )
  )
    return "specialist";
  return "conversation";
}

// Bound the serialized payload as well as message count, including escaped text.
export function recentHistory(rows) {
  if (!Array.isArray(rows)) return [];
  const result = [];
  let remaining = 9500;
  for (const row of rows.slice(-20).reverse()) {
    if (
      !row ||
      !["user", "assistant"].includes(row.role) ||
      typeof row.text !== "string"
    )
      continue;
    const entry = { role: row.role, text: row.text.slice(0, 1800) };
    const size = JSON.stringify(entry).length + 1;
    if (size > remaining) {
      if (!result.length)
        result.push({ role: entry.role, text: entry.text.slice(0, 1200) });
      break;
    }
    result.unshift(entry);
    remaining -= size;
  }
  return result;
}
