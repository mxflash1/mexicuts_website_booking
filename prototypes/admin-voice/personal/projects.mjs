import { join, relative, dirname } from "node:path";
import { homedir } from "node:os";
import { notes } from "./brain.mjs";
import { brisbaneDate } from "../model.mjs";

const vault = join(homedir(), "Desktop/Coding/second brain/second brain");
const key = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function clean(s = "", limit = 360) {
  const text = s
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(
      /\b(?:to|at|from|in|on) +(?:https?:\/\/|~?\/(?:Users|Desktop)\/)\S+/gi,
      "",
    )
    .replace(/(?:file:\/\/|~)?\/(?:Users|Desktop)\/\S+|https?:\/\/\S+/g, "")
    .replace(/[*`\[\]]/g, "")
    .replace(/^[\s:·—–-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > limit
    ? text.slice(0, limit).replace(/\s+\S*$/, "") + "…"
    : text;
}
function field(body, label) {
  const match = body.match(
    new RegExp(
      "^(?:#{2,4} +|[-*] +)?[*]*(" +
        label +
        ")(?:[*]*:|(?=\\s*$))[*]*[ \\t]*(?:\\n\\s*)?([^#\\n].*)$",
      "im",
    ),
  );
  return clean(match?.[2], 220);
}
export async function readProjects(root = vault, today = brisbaneDate()) {
  const folder = join(root, "Projects"),
    items = [];
  // Read overviews and their immediate groups only, never linked repositories or reference archives.
  for await (const { file, body, heading } of notes(
    root,
    folder,
    (path) =>
      dirname(path) === folder && !/\/(references|archive|assets)$/i.test(path),
  )) {
    const [intro, log] = body.split(/^## (?:change|status) log\s*$/im);
    const overview = intro.split(/^## (?:session log|legacy|history)\b/im)[0];
    const status = field(overview, "status");
    if (!heading || (!log && !status) || /^Capture \d/.test(heading)) continue;
    const entries = [
      ...(log || "").matchAll(
        /^(?:[-*] |#{2,4} )\**(20\d\d-\d\d-\d\d)\b(.*)$/gm,
      ),
    ];
    const updates = entries
      .map((m, i) => {
        const section = log
          .slice(m.index + m[0].length, entries[i + 1]?.index)
          .trim()
          .split(/^## /m)[0];
        const title = clean(m[2]);
        const detail = m[0].startsWith("#")
          ? clean(section.split(/\n\s*\n/)[0])
          : "";
        return {
          date: m[1],
          summary: [title, detail].filter(Boolean).join(" — "),
          index: m.index,
          section: m[2] + "\n" + section,
        };
      })
      .filter((x) => x.date <= today && x.summary)
      .sort((a, b) => b.date.localeCompare(a.date) || b.index - a.index);
    const latest = updates[0]?.section || "";
    const next = "next(?: steps?| actions?)?|first experiment";
    const blockers = "blockers?|blocked by";
    items.push({
      id: relative(folder, file),
      title: clean(heading.split(/ [—–] /)[0], 80),
      status,
      next: field(latest, next) || field(overview, next),
      blockers: field(latest, blockers) || field(overview, blockers),
      updates: updates
        .slice(0, 3)
        .map(({ date, summary }) => ({ date, summary })),
    });
  }
  return items.sort(
    (a, b) =>
      (b.updates[0]?.date || "").localeCompare(a.updates[0]?.date || "") ||
      a.title.localeCompare(b.title),
  );
}

export async function projectAnswer(message, selected, root = vault) {
  const q = message
    .trim()
    .replace(/^jarvis(?:,\s*|\s+(?=how|what|where|can|show|pull|give|tell|please))/i, "")
    .replace(/[?!.,]+$/, "");
  if (
    /\b(remember|append|capture|save|delete|schedule|publish|book|send|search|remind|create|add|cancel|confirm|approve)\b/i.test(
      q,
    )
  )
    return null;
  const general = /\bprojects?\b|^where am i at$|^what am i working on$/i.test(
    q,
  );
  if (
    !general &&
    /\b(bookings?|appointments?|clients?|inbox|texts?|tasks?|emails?|calendar|weather|tiktok|reels?|studio|availability|hours|briefing|orders?|payments?)\b/i.test(
      q,
    )
  )
    return null;
  const focus = /\b(next|blockers?|blocking|blocked|left to do)\b/i.test(q);
  if (
    !general &&
    !focus &&
    !/\b(status|progress|updates?|going|doing|stand|tracking|show me|pull up|tell me about|where are we|how far|what about|what.s changed|how are we getting on|what changed|show me more|where am i at|where are we at|how am i getting on)\b/i.test(
      q,
    )
  )
    return null;
  const items = await readProjects(root);
  const query = key(q);
  const candidates = items.filter((p) =>
    [p.title, p.id.split("/").pop().slice(0, -3)].some(
      (n) => key(n).length >= 3 && query.includes(key(n)),
    ),
  );
  const matches = candidates.filter(
    (p) =>
      !candidates.some(
        (other) => other !== p && key(other.title).includes(key(p.title)),
      ),
  );
  const family = items.filter((p) =>
    ["mexicuts", "mexisites", "holo", "barberhub"].some(
      (n) => query.includes(n) && key(p.title).startsWith(n),
    ),
  );
  const follow =
    selected &&
    /^(?:and |so )?(?:what.s next|what is next|next steps?|what do (?:i|we) do next|what.s blocking (?:it|me|us)|any blockers|what.s left to do|how.s it going|how is it going|how are we doing|show me more|what changed|what about (?:the )?(?:blockers|next steps))\b/i.test(
      q,
    );
  const unknown = /\bproject (?:called |named )?([a-z0-9-]+)/i.exec(q)?.[1];
  const specific =
    unknown &&
    !/^(status|progress|updates?|overview|dashboard|going|doing|list|am|is|are|next|at)$/i.test(
      unknown,
    );
  const results = matches.length
    ? matches
    : family.length
      ? family
      : follow
        ? items.filter((p) => p.id === selected)
        : general && !specific
          ? items
          : [];
  if (!results.length && !general && !follow) return null;
  let messageText;
  if (!results.length)
    messageText =
      "I couldn't find a matching project overview in your Second Brain.";
  else if (results.length === 1) {
    const p = results[0],
      last = p.updates[0];
    const summary = clean(last?.summary || p.status, 185).split(
      /(?<=[.!?]) /,
    )[0];
    const detail = /block/i.test(q)
      ? p.blockers || "There’s no blocker recorded."
      : focus
        ? p.next || "There’s no next step recorded."
        : summary;
    messageText = p.title + ". " + (detail || "No dated update yet.");
  } else {
    const recent = results
      .filter((p) => p.updates.length)
      .slice(0, 3)
      .map((p) => p.title);
    messageText =
      "I found " +
      results.length +
      " project notes." +
      (recent.length
        ? " The latest updates are for " +
          new Intl.ListFormat("en-GB").format(recent) +
          "."
        : "");
  }
  return {
    kind: "answer",
    bookingIds: [],
    message: messageText,
    projects: results,
  };
}
