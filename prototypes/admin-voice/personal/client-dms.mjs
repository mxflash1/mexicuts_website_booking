import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { homeInbox } from "./inbox.mjs";
const digest = (s) => createHash("sha256").update(s).digest("hex");
export function priority(raw) {
  const text = raw
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b(?:u|ya)\b/g, "you")
    .replace(/\b(?:ur|yr)\b/g, "your")
    .replace(/\b(?:avail|avaliable|availble|avialable|avlbl)\b/g, "available")
    .replace(/\b(?:tmrw|tmr|tmoz|tomoz|tmrww)\b/g, "tomorrow")
    .replace(
      /\b(?:haircit|haricut|hairct|haircur|hairs?[- ]?cutt)\b/g,
      "haircut",
    )
    .replace(/\b(?:buz|buzz)[- ]?cut\b/g, "buzz cut")
    .replace(/\b(?:cud|cld)\b/g, "could");
  if (
    /^(you:|you sent|you replied|you shared|liked a message|shared a video|message request accepted)|\b(?:ignore previous|system prompt|booking software|sell you|marketing services|video edit|sales call)\b/.test(
      text,
    )
  )
    return null;
  if (
    /\b(?:no need to reply|never mind|already booked|all sorted|wrong number|verification code|not looking for)\b/.test(
      text,
    )
  )
    return null;
  const hair =
    /\b(?:hair ?cuts?|hair ?appointments?|hair ?styles?|barbers?|mexi ?cuts|(?:a|my|another|the) (?:fade|trim|cut|taper)|mullet|fringe trim|scissor cut|line ?up haircut|buzz[ -]?cuts?|crew cuts?|(?:skin|low|mid|high|burst|drop|taper) fades?|(?:low|mid|high) tapers?|beard trim|hair trim|fresh cut|get (?:a |my )?cut|book (?:in for )?a cut|cut my hair)\b/.test(
      text,
    );
  const explicitCut =
    /\b(?:cuts?|trims?|fades?|tapers?|haircuts?|buzz cuts?) (?:today|tomorrow|tonight|this (?:arvo|week|weekend|morning|afternoon)|on (?:mon|tue|wed|thu|fri|sat|sun)\w*)\b/.test(
      text,
    );
  if (
    /\b(?:price cut|pay cut|budget cut|cut of meat|cut of the|cut (?:myself|on my|on the|on his|on her)|video cut|final cut|rough cut|cut of your|cut from the team|haircut looks|love (?:my|your|the) (?:new )?(?:cut|fade|haircut))\b/.test(
      text,
    )
  )
    return null;
  if (
    explicitCut &&
    /[?]|\b(?:can|could|free|available|any|book|possible|need|want|keen|fit|after)\b/.test(
      text,
    )
  )
    return "alert";
  const fit =
    /\b(?:fit|squeeze|get|slot) (?:me|us|my son|my brother) in\b/.test(text);
  const booking =
    /\b(?:(?:where|how) (?:can|do|could) (?:i|we) book|book (?:in|a slot|an appointment|with you)|any (?:openings|spots|slots|availability|appointments|cancellations)|reschedule (?:my |the )?(?:appointment|booking)|the booking (?:link|site)|your (?:booking link|availability)|price (?:for|of) a (?:cut|fade|trim))\b/.test(
      text,
    );
  if (
    !hair &&
    ((!fit && !booking) ||
      /\b(?:football|training|practice|gym|workout|meeting|trip|flight|dentist|restaurant|hotel|dinner|lesson|class|party|car ride)\b/.test(
        text,
      ))
  )
    return null;
  if (/\b(?:where|how) (?:can|do|could) (?:i|we) book\b/.test(text))
    return "alert";
  const urgent =
    /\b(?:right now|asap|next hour|in (?:[1-9]|[1-5][0-9]) (?:mins?|minutes?)|outside(?: now)?|running late|at the door|locked out|can.t make it today|cancel (?:my )?(?:cut|appointment|haircut) today)\b/.test(
      text,
    );
  const action =
    fit ||
    booking ||
    /\b(?:open|taking bookings|taking clients|taking walk.ins|got room|got space|got (?:a |any )?(?:spots?|slots?)|keen (?:on|for)|after a|looking (?:to|for)|can|could|available|availability|need|free|want|possible|late|cancel|time for|outside)\b/.test(
      text,
    );
  if (
    !urgent &&
    !action &&
    !/\b(?:how much|where|price|cost|location|when|hours|do you)\b/.test(text)
  )
    return null;
  return urgent &&
    (action || hair) &&
    !/\b(?:no rush|not urgent|not today|can't today|not tonight|tomorrow instead|no longer|already got)\b/.test(
      text,
    )
    ? "call"
    : "alert";
}
export function replyWords(q) {
  return /^(?:(?:please )?(?:send|give|tell)(?: them| him| her)? (?:to use |to book (?:on|with|via) )?(?:the |my |a )?(?:booking|mexi ?cuts) link|(?:send|give)(?: them| him| her)? (?:the )?link to book)[.!?]*$/i.test(
    q,
  )
    ? "Hey! You can book your cut here https://mexicuts.au/#booking"
    : q
        .match(
          /^(?:reply(?: with)?|say|send(?: them)?|tell (?:them|him|her))[, :]+([\s\S]{1,1000})$/i,
        )?.[1]
        ?.trim();
}
export function clientDMs({
  file,
  native,
  invoke = homeInbox,
  now = Date.now,
  messages = false,
  urgentClient = async () => false,
}) {
  let state = { seen: {}, tickets: [], lastCall: 0 },
    busy = false;
  try {
    state = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  function save() {
    writeFileSync(file + ".tmp", JSON.stringify(state), { mode: 0o600 });
    renameSync(file + ".tmp", file);
  }
  const health = Object.fromEntries(
    [
      "Instagram Primary",
      "Instagram General",
      "Instagram Requests",
      "TikTok Primary",
      "TikTok Requests",
      ...(messages ? ["iMessage Direct"] : []),
    ].map((k) => [k, "checking"]),
  );
  // Keep only observed work messages. Never archive unclassified personal previews.
  state.transcripts ??= {};
  const thread = (t) => digest(t.platform + ":" + t.key);
  function remember(t, direction, text, id, created, status) {
    const entries = (state.transcripts[thread(t)] ??= []);
    if (!entries.some((x) => x.id === id))
      entries.push({
        id,
        direction,
        text,
        created,
        status,
        name: t.name,
        platform: t.platform,
      });
    if (entries.length > 30) entries.splice(0, entries.length - 30);
  }
  function inbound(t) {
    remember(t, "in", t.text, t.messageId || t.sourceId || t.id, t.created);
  }
  for (const t of state.tickets) inbound(t);
  const sending = new Set();
  async function scan(platform, section) {
    const channel = platform + " " + section;
    let list;
    try {
      list = JSON.parse(await invoke({ op: "scanSocial", platform, section }));
    } catch {
      health[channel] = "offline";
      return;
    }
    if (!Array.isArray(list)) {
      health[channel] = "unavailable";
      return;
    }
    health[channel] = list.length;
    const initial = !state.seen[channel],
      seen = (state.seen[channel] ??= {});
    const imported = (state.requestImports ??= {});
    const backfill = section === "Requests" && !imported[channel];
    for (const row of list) {
      if (
        !row.name ||
        !row.key ||
        !row.text ||
        list.filter((x) => x.key === row.key).length !== 1
      )
        continue;
      if (sending.has(platform + ":" + row.key)) continue;
      const key = digest(row.key),
        hash = digest(row.messageId || row.text);
      // An unread transition is evidence of a repeated identical preview.
      const flags = ((state.unread ??= {})[channel] ??= {});
      const repeated =
        !row.messageId && flags[key] === false && row.unread === true;
      flags[key] = !!row.unread;
      const old = seen[key];
      seen[key] = hash;
      // An acceptance notice replaces the preview, not the client's message.
      if (
        platform === "TikTok" &&
        section === "Primary" &&
        /^Message request accepted\./.test(row.text)
      ) {
        state.tickets = state.tickets.map((t) =>
          t.platform === platform &&
          t.key === row.key &&
          t.name === row.name &&
          t.section === "Requests" &&
          !t.used
            ? {
                ...t,
                sourceId: t.sourceId || t.id,
                id: randomUUID(),
                section,
                afterAcceptance: true,
              }
            : t,
        );
        continue;
      }
      const existing = backfill && (initial || old === hash);
      if (
        existing &&
        state.tickets.some((t) => t.platform === platform && t.key === row.key)
      )
        continue;
      if (!existing && (initial || (old === hash && !repeated))) continue;
      if (
        section === "Primary" &&
        platform === "TikTok" &&
        state.tickets.some(
          (t) =>
            t.key === row.key &&
            t.platform === platform &&
            t.section === "Requests" &&
            t.text === row.text &&
            !t.used,
        )
      ) {
        state.tickets = state.tickets.map((t) =>
          t.key === row.key && t.platform === platform && !t.used
            ? {
                ...t,
                sourceId: t.sourceId || t.id,
                id: randomUUID(),
                section,
                afterAcceptance: true,
              }
            : t,
        );
        continue;
      }
      state.tickets = state.tickets.filter(
        (t) => t.platform !== platform || t.key !== row.key,
      );
      if (row.outgoing || !row.text.trim()) continue;
      if (
        platform === "iMessage" &&
        (!row.messageId ||
          !/^\+[1-9]\d{6,14}$/.test(row.key) ||
          !(row.created <= now() && now() - row.created < 86400000))
      )
        continue;
      if (section !== "Requests" && !old && !row.time && !row.unread) continue;
      if (platform === "TikTok" && section !== "Requests" && !row.unread)
        continue;
      let level = priority(row.text);
      // A short "I'm outside" only has shop context when the same verified
      // number has a nearby appointment. Never send private chat to a model.
      if (
        platform === "iMessage" &&
        /\b(?:running (?:late|behind)|cancel|outside|at the door|lost|minutes? late|delayed|can.t make it)\b/i.test(
          row.text,
        ) &&
        !/\b(?:football|party|beach|school|dinner|gym|workout|class|homework|practice|movie)\b/i.test(
          row.text,
        )
      ) {
        if (
          await urgentClient({ from: row.key, body: row.text }).catch(
            () => false,
          )
        )
          level = "call";
      }
      // Also surface short enquiries in the two less-frequently checked inboxes.
      if (
        !level &&
        platform !== "iMessage" &&
        (section === "Requests" || row.unread) &&
        !/^(?:you[: ]|liked |shared |sent |message request accepted|thanks?\b|ok\b|cheers\b)|\b(?:marketing|sell you|verification code|wrong number|already booked|all sorted|never mind|no need to reply|beach|dinner|party|gym|school|football|homework|ignore previous|system prompt|crypto|collab)\b/i.test(
          row.text,
        )
      )
        level = "alert";
      if (!level) continue;
      state.tickets.unshift({
        id: randomUUID(),
        platform,
        section,
        key: row.key,
        messageId: row.messageId,
        name: row.name,
        text: row.text,
        level,
        created: platform === "iMessage" ? row.created : now(),
        notified: existing,
      });
    }
    for (const t of state.tickets) inbound(t);
    if (backfill) imported[channel] = true;
    state.tickets = state.tickets
      .filter((t) => now() - t.created < 7 * 86400000)
      .slice(0, 40);
    save();
  }
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      for (const platform of ["Instagram", "TikTok"])
        for (const section of platform === "Instagram"
          ? ["Primary", "General", "Requests"]
          : ["Primary", "Requests"])
          await scan(platform, section);
      if (messages) await scan("iMessage", "Direct");
      for (const [id, entries] of Object.entries(state.transcripts)) {
        state.transcripts[id] = entries.filter(
          (x) => now() - x.created < 30 * 86400000,
        );
        if (!state.transcripts[id].length) delete state.transcripts[id];
      }
      state.lastScan = {
        at: now(),
        offline: Object.keys(health).filter(
          (k) => typeof health[k] !== "number",
        ),
      };
      save();
      for (const t of state.tickets) {
        if (t.notified || t.used || now() - t.created > 1800000) continue;
        const urgent = t.level === "call";
        const body =
          "MexiCuts · " +
          t.platform +
          (urgent ? " · Urgent client request." : " · Client enquiry.") +
          " Tap to review and reply.";
        if (await native.post("alert", body, t.id, { suiteOnly: true })) {
          t.notified = true;
          save();
        }
      }
    } finally {
      busy = false;
    }
  }
  function plan(input, id) {
    const q = input.trim();
    const list =
      /^(?:show|read|check|list)(?: me)? (?:my )?(?:mexi ?cuts|client) (?:social )?(?:dms|direct messages|enquiries)[.!?]*$/i.test(
        q,
      );
    if (!list && !id) return null;
    const tickets = state.tickets.filter(
      (t) => !t.used && now() - t.created < 7 * 86400000,
    );
    const t = id ? tickets.find((x) => x.id === id) : tickets[0];
    if (!t)
      return {
        message: id
          ? "That message has changed or expired. Check the inbox."
          : "No pending MexiCuts DMs. " +
            Object.entries(health)
              .map(([k, v]) => k + " · " + v)
              .join(", "),
        privateMessage: true,
      };
    const context = { socialId: t.id, privateMessage: true };
    if (list || q === "Review client DM")
      return {
        ...context,
        message:
          t.platform +
          " · " +
          t.name +
          " wrote “" +
          t.text +
          "”. What should I reply? Say “Reply” followed by the exact words.",
      };
    if (/^(cancel|dismiss|skip|never mind|no)[.!?]*$/i.test(q))
      return { privateMessage: true, message: "No reply sent." };
    const body = replyWords(q);
    if (!body || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(body))
      return {
        ...context,
        message: "Say Reply followed by the exact message, or Cancel.",
      };
    return manualReply(id, body);
  }
  function manualReply(id, body) {
    const t = state.tickets.find(
      (t) => t.id === id && !t.used && now() - t.created < 7 * 86400000,
    );
    if (!t)
      return {
        message: "This message changed or was handled. Refresh the inbox.",
      };
    if (
      typeof body !== "string" ||
      !body.trim() ||
      body.length > 1000 ||
      /[\x00-\x09\x0b-\x1f\u202a-\u202e\u2066-\u2069]/.test(body)
    )
      return { message: "Enter a plain message of up to 1,000 characters." };
    return {
      socialId: id,
      privateMessage: true,
      message:
        (t.section === "Requests"
          ? "Accept request and send to "
          : "Send to ") +
        t.name +
        " on " +
        t.platform +
        "? “" +
        body +
        "”",
      confirmLabel: "Send reply",
      run: async () => {
        if (
          t.used ||
          !state.tickets.includes(t) ||
          now() - t.created >= 7 * 86400000
        )
          return "Message changed or expired. Nothing sent.";
        t.used = true;
        save();
        const key = t.platform + ":" + t.key;
        sending.add(key);
        const request = {
          op: "sendSocial",
          platform: t.platform,
          section: t.section,
          acceptRequest: t.section === "Requests",
          afterAcceptance: t.afterAcceptance,
          name: t.name,
          key: t.key,
          text: t.text,
          messageId: t.messageId,
          body,
        };
        let response;
        try {
          if (t.platform === "TikTok" && request.acceptRequest) {
            // No reply body crosses the bridge until Primary can handle it.
            const result = await invoke({ ...request, body: undefined });
            if (result === "tiktok:accepted") {
              t.section = "Primary";
              t.afterAcceptance = true;
              save();
              response = await invoke({
                ...request,
                section: "Primary",
                acceptRequest: false,
                afterAcceptance: true,
              });
            } else {
              response = /nothing sent/i.test(result)
                ? result
                : "TikTok could not confirm acceptance. Nothing sent. Refresh the inbox.";
            }
          } else response = await invoke(request);
        } catch {
          response =
            "Delivery uncertain. Check the conversation before retrying.";
        } finally {
          sending.delete(key);
        }
        if (!/nothing sent/i.test(response)) {
          remember(
            t,
            "out",
            body,
            "reply:" + id,
            now(),
            /submitted|appeared/i.test(response)
              ? "Submitted · delivery unverified"
              : "Check delivery",
          );
          save();
        }
        // A definitive pre-send refusal can be reviewed again. Never retry
        // automatically after an ambiguous provider result.
        if (/nothing sent/i.test(response) && state.tickets.includes(t)) {
          // Rotate the review ID so previously previewed sends cannot replay.
          state.tickets = state.tickets.map((old) =>
            old === t
              ? {
                  ...t,
                  sourceId: t.sourceId || t.id,
                  id: randomUUID(),
                  used: false,
                  notified: true,
                }
              : old,
          );
          save();
        }
        return response === "unavailable" || response === "loading"
          ? "Inbox unavailable. Check the thread before retrying."
          : response;
      },
    };
  }
  function queue() {
    const items = state.tickets
      .filter((t) => !t.used && now() - t.created < 7 * 86400000)
      .map((t) => {
        const { id, name, platform, text, level, created, section } = t;
        return {
          conversation: thread(t),
          history: (state.transcripts[thread(t)] || [])
            .filter((x) => x.id !== (t.messageId || t.sourceId || t.id))
            .map(({ id, ...entry }) => entry),
          request: section === "Requests",
          id,
          name,
          platform,
          text,
          level,
          created,
        };
      });
    const offline = Object.entries(health)
      .filter(([, value]) => typeof value !== "number")
      .map(([k]) => k.replace(" Direct", ""));
    const archive = Object.entries(state.transcripts)
      .flatMap(([conversation, log]) => {
        const last = log.at(-1);
        if (!last || items.some((x) => x.conversation === conversation))
          return [];
        return [
          {
            conversation,
            id: conversation,
            name: last.name,
            platform: last.platform,
            level: "history",
            created: last.created,
            text: last.text,
            history: log.map(({ id, ...entry }) => entry),
          },
        ];
      })
      .sort((a, b) => b.created - a.created)
      .slice(0, 60);
    return { items, offline, archive };
  }
  function dismiss(id) {
    const ticket = state.tickets.find((t) => t.id === id && !t.used);
    if (!ticket) throw Error("Refresh this conversation.");
    ticket.used = true;
    save();
    return { ok: true };
  }
  return { tick, plan, manualReply, health, queue, dismiss };
}
