import { createHash } from "node:crypto";

const platforms = ["Instagram", "TikTok", "iMessage"];
const lower = (s) => s.trim().toLowerCase();
const same = (a, b) => lower(a) === lower(b);
const note = (message) => ({ privateMessage: true, message });
const usage =
  "Try “Who needs a reply?”, “Show Instagram messages from Alex”, “Search Inbox for Friday”, “Reply to Alex on Instagram: Your exact message” or “iMessage Alex Smith: Your exact message”. Review the draft and tap Send yourself.";
const stamp = (r) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        r.conversation,
        r.id,
        r.replyID,
        r.created,
        r.platform,
        r.name,
        r.text,
        !!r.archived,
      ]),
    )
    .digest("hex");
const all = (q) =>
  [...q.items, ...q.archive].filter((r) => platforms.includes(r.platform));
const describe = (r) =>
  r.platform +
  " · " +
  r.name +
  (r.archived ? " · archived" : "") +
  (r.request ? " · request" : "");
const safeText = (s) => String(s).replace(/[\u202a-\u202e\u2066-\u2069]/g, "");
export async function inboxTurn({
  message,
  clientInbox,
  directory,
  messageClient,
  db,
  controls,
  uid,
  selection,
}) {
  const raw = message
    .trim()
    .replace(/^(?:(?:can|could|would) you |please )+/i, "");
  const edit = raw.match(
    /^(?:edit draft|change draft to|reply|say)\s*:\s*([\s\S]+)$/i,
  );
  const [head] = raw.split(":", 1);
  if (
    !edit &&
    !/\b(?:inbox|imessages?|sms|dms?|messages?|chats?|conversations?|texts?|reply|replies|unanswered|unreplied|matches|extra contacts?|twilio)\b/i.test(
      head,
    ) &&
    !/^(?:add contact|remove contact|archive|unarchive|restore|link|unlink|read|reveal|send|draft|compose|show|search|find)\b.*\b(?:instagram|tiktok)\b/i.test(
      head.replace(
        /.*\b(?:reels?|posts?|stories|story|edits?|ideas?|analytics|views|performance|caption|templates?|videos?|schedule|clips?|reference|audio|track)\b.*/i,
        "",
      ),
    ) &&
    !/^(?:who|what).*needs? (?:an? )?response|^(?:show|list|review) (?:pending )?(?:instagram )?requests\b/i.test(
      head,
    )
  )
    return null;
  if (
    /\b(?:text overlay|on.screen text|caption text|text style)\b/i.test(head) &&
    !edit &&
    !/inbox|imessage|reply|messages?|dms?/i.test(head)
  )
    return null;
  if (/\b(?:sms|twilio)\b/i.test(head))
    return note(
      "Only business iMessage, Instagram and TikTok are available here.",
    );
  const q = structuredClone(clientInbox.queue()),
    rows = all(q);
  const channels = platforms.filter((p) =>
    new RegExp("\\b" + p + "s?\\b", "i").test(head),
  );
  if (channels.length > 1)
    return note("Choose one channel or ask for all Inbox conversations.");
  const channel = channels[0];
  const contacts = await directory.read(db, q, true).catch(() => null);
  const client = (id) => contacts?.clients.find((c) => c.id === id);
  const linked = (r) => client(contacts?.links[r.conversation]);
  const candidates = rows.filter((r) => !channel || r.platform === channel);
  const select = (name) =>
    candidates.filter(
      (r) => same(r.name, name) || same(linked(r)?.name || "", name),
    );
  const unique = (matches) => (matches.length === 1 ? matches[0] : null);
  const ambiguous = note(
    "Choose one exact conversation name and channel from Inbox. Nothing changed.",
  );
  const fresh = (r) =>
    unique(all(clientInbox.queue()).filter((x) => stamp(x) === stamp(r)));
  const preview = (change, extra = {}) => ({
    ...controls.preview(change, uid),
    privateMessage: true,
    ...extra,
  });
  const present = (r) => ({ selection: stamp(r) });
  const unavailable = q.offline?.length
    ? "\nUnavailable feeds: " +
      q.offline.join(", ") +
      ". Showing saved messages."
    : "";
  const contact = raw.match(
    /^(add|remove) (?:extra )?contact (Instagram|TikTok|iMessage) (\S+) (?:to|from|for) (.+)$/i,
  );
  const binding = raw.match(
    /^(link|unlink) (?:the )?(Instagram|TikTok|iMessage) (?:chat |conversation )?(.+?) (?:to|from) (.+)$/i,
  );
  const decision = raw.match(
    /^(decline|restore) (?:suggested )?matches for (Instagram|TikTok|iMessage) (.+)$/i,
  );
  if (contact || binding || decision) {
    if (!contacts) return note("Client directory unavailable.");
    const [_, verb, , value, name] = contact || binding || decision;
    const r = contact ? null : unique(select(value));
    if (!contact && !r) return ambiguous;
    const c = decision
      ? null
      : unique(contacts.clients.filter((c) => same(c.name, name)));
    if (!decision && !c) return note("Choose one exact Admin client name.");
    const input = { version: contacts.version, confirmed: true };
    let detail = "";
    if (decision) {
      const list = contacts.suggestions[r.conversation] || [];
      if (lower(verb) === "decline" && !list.length)
        return note("No current suggestions.");
      Object.assign(input, {
        decision: lower(verb),
        conversation: r.conversation,
      });
      detail = list.map((x) => client(x.id)?.name).join(", ");
    } else {
      Object.assign(input, { client: c.id, contacts: c.contacts, changes: [] });
      if (binding) {
        const previous = contacts.links[r.conversation];
        if (previous && previous !== c.id)
          return note("Unlink the existing client first.");
        input.changes.push({
          conversation: r.conversation,
          link: lower(verb) === "link",
        });
      } else if (lower(verb) === "add")
        input.contacts = [...c.contacts, { platform: channel, value }];
      else {
        input.contacts = c.contacts.filter(
          (x) => x.platform !== channel || !same(x.value, value),
        );
        if (input.contacts.length === c.contacts.length)
          return note("Choose the exact saved contact.");
      }
    }
    return preview({
      message: raw + "? " + detail,
      confirmLabel: "Save Inbox changes",
      run: async () => {
        if (r && !fresh(r)) return "Conversation changed. Review again.";
        try {
          const saved = await directory.save(db, clientInbox, input);
          const after = await directory.read(db, clientInbox.queue(), true);
          return after.version === saved.version
            ? "Verified Inbox changes."
            : "Check Inbox before retrying. Contacts changed.";
        } catch (e) {
          return (
            e.publicMessage || "Check Inbox before retrying. Save unverified."
          );
        }
      },
    });
  }
  const extra = raw.match(
    /^(?:show|list|review) (?:the )?extra contacts? for (.+)$/i,
  );
  if (extra) {
    const c = unique(
      (contacts?.clients || []).filter((c) => same(c.name, extra[1])),
    );
    return note(
      c
        ? c.name +
            " · " +
            (c.contacts.map((x) => x.platform + " " + x.value).join(", ") ||
              "No extra contacts.")
        : "Choose one exact Admin client name.",
    );
  }
  const draft = raw.match(
    /^(?:(?:draft|compose|send|write) (?:an? )?)?(?:reply|message|dm|imessage|text|instagram|tiktok)(?: (?:message|dm|reply))? (?:to )?(.+?)\s*(?::\s*| saying | that says )([\s\S]+)$/i,
  );
  if (draft || edit) {
    const body = (edit || draft).at(-1);
    const target = draft?.[1]
      .replace(/ (?:on|via|by) (?:instagram|tiktok|imessage)$/i, "")
      .trim();
    const matches = edit
      ? rows.filter((r) => stamp(r) === selection)
      : select(target);
    const r = unique(matches);
    if (!r && (!draft || matches.length || channel !== "iMessage"))
      return ambiguous;
    if (r && !edit && !channel)
      return note(
        "Specify " + r.platform + " or another channel to draft a reply.",
      );
    if (r && q.offline?.some((s) => s.startsWith(r.platform)))
      return note("Channel unavailable. Check Inbox before replying.");
    const change = r
      ? clientInbox.manualReply(r.replyID || r.id, body)
      : await messageClient({ privateInbox: true }, uid, {
          target,
          channel,
          body,
        });
    if (!change?.run)
      return note(change?.message || "Refresh Inbox before replying.");
    const run = change.run;
    return preview(
      {
        ...change,
        message: r
          ? (r.request ? "Accept request and send" : "Send") +
            " via " +
            r.platform +
            " to " +
            r.name +
            "?\n\n" +
            body
          : change.message,
        confirmLabel: "Send via " + (r?.platform || channel),
        run: async () => {
          if (r && !fresh(r)) return "Conversation changed. Nothing sent.";
          if (r && contacts) {
            const now = await directory.read(db, clientInbox.queue(), true);
            if (now.links[r.conversation] !== contacts.links[r.conversation])
              return "Client link changed. Nothing sent.";
          }
          return run();
        },
      },
      {
        ...(r ? present(r) : {}),
        draftBody: body,
        draftPrefix: r ? "Edit draft: " : "iMessage " + target + ": ",
      },
    );
  }
  const filing = raw.match(
    /^(archive|restore|unarchive|reveal) (?:the )?(?:inbox )?(?:instagram|tiktok|imessage)?\s*(?:chat |conversation |messages? )?(?:(?:with|from|for) )?(.+?)(?: on (?:instagram|tiktok|imessage))?$/i,
  );
  if (filing) {
    const r = unique(select(filing[2]));
    if (!r) return ambiguous;
    if (lower(filing[1]) === "reveal")
      return preview({
        message: "Open " + describe(r) + "? This may mark it read.",
        confirmLabel: "Open chat",
        run: async () =>
          fresh(r)
            ? (await clientInbox.reveal(r.id)).message
            : "Conversation changed.",
      });
    const archive = lower(filing[1]) === "archive";
    if (!!r.archived === archive)
      return note("Already " + (archive ? "archived." : "active."));
    return preview({
      message: (archive ? "Archive " : "Restore ") + describe(r) + "?",
      confirmLabel: archive ? "Archive" : "Restore",
      run: async () => {
        if (!fresh(r)) return "Conversation changed. Review again.";
        const problem = clientInbox.setArchived({
          rows: [{ ...r, archived: !!r.archived }],
          archive,
        });
        return (
          problem ||
          (all(clientInbox.queue()).some(
            (x) =>
              x.conversation === r.conversation && !!x.archived === archive,
          )
            ? archive
              ? "Archived."
              : "Restored."
            : "Check Inbox. Change unverified.")
        );
      },
    });
  }
  const search = raw
    .match(/(?:search|find).*?\b(?:for|containing|about)\s+(.+)$/i)?.[1]
    ?.replace(/^["“]|["”]$/g, "");
  const name = !search
    ? raw.match(
        /\b(?:from|with|for) (.+?)(?: on (?:instagram|tiktok|imessage))?[?.!]*$/i,
      )?.[1]
    : null;
  if (
    !/^(?:what|who|which|any|do|have|check|list|show|read|open|find|search|review|inbox|pending|unanswered|archived|instagram|tiktok|imessages?)\b/i.test(
      raw,
    )
  )
    return note(usage);
  let found = name ? select(name) : candidates;
  if (search)
    found = found.filter((r) =>
      [r, ...r.history].some((x) => lower(x.text).includes(lower(search))),
    );
  if (/\brequests?\b/i.test(head)) found = found.filter((r) => r.request);
  if (/\b(?:reply|replies|unanswered|response|pending)\b/i.test(head))
    found = found.filter((r) => q.items.includes(r));
  if (/\barchived\b/i.test(head)) found = found.filter((r) => r.archived);
  else if (!name && !search) found = found.filter((r) => !r.archived);
  const lines = found
    .sort((a, b) => b.created - a.created)
    .slice(0, 25)
    .map((r) => {
      const c = linked(r);
      const info = !contacts
        ? "Directory unavailable"
        : c
          ? "Linked to " +
            c.name +
            " " +
            c.contacts.map((x) => x.platform + " " + x.value).join(", ")
          : contacts.declined.includes(r.conversation)
            ? "Matches declined"
            : (contacts.suggestions[r.conversation] || [])
                .map((x) => "Suggested: " + client(x.id)?.name)
                .join(", ") || "Unlinked";
      const log = [...r.history, ...(q.items.includes(r) ? [r] : [])];
      return (
        describe(r) +
        " · " +
        info +
        "\n" +
        log
          .slice(found.length === 1 ? -30 : -1)
          .map(
            (x) =>
              (x.direction === "out" ? "You" : r.name) +
              ": " +
              safeText(x.text),
          )
          .join("\n")
      );
    });
  return {
    ...note(
      (lines.length ? lines.join("\n\n") : "No matching saved conversations.") +
        (found.length > 25 ? "\nShowing 25 of " + found.length : "") +
        unavailable,
    ),
    ...(found.length === 1 ? present(found[0]) : {}),
  };
}
