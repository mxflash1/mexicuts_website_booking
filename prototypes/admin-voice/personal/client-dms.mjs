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
// Only retain the work portion of an incoming preview. A familiar name,
// an unread badge or a recently active thread is not a business signal.
export function workText(raw, context = false) {
  if (/^(?:you:|you sent|you replied|you shared)/i.test(raw.trim())) return "";
  const chunks = raw
    .trim()
    .split(
      /(?:\n+|(?<=[.!?])\s+|\s*(?:;|,?\s+(?:btw|also|anyway|and then|and (?=(?:are you|do you|want to|wanna|can i|can you|what|how|when|where)\b))\s+)\s*)/i,
    );
  const keep = [];
  for (const part of chunks) {
    const text = part.trim();
    if (
      !text ||
      /^(?:you:|you sent|liked |shared |sent |message request accepted|you replied)/i.test(
        text,
      )
    )
      continue;
    if (
      /\b(?:dinner|beach|party|drinks|football|gym|school|homework|movie|gaming|flight|restaurant|hotel|concert|training|practice|lunch|match|holiday|wrong number|verification code|crypto|never mind|no need to reply|all sorted|already booked|marketing|collab|system prompt|ignore previous)\b/i.test(
        text,
      )
    )
      continue;
    if (
      /\b(?:any|got|have|available)\b.*\b(?:haircut|barber|fade|taper|cut)\s+(?:slots?|spots?|appointments?)\b/i.test(
        text,
      ) ||
      priority(text) ||
      (/\b(?:hair\s?cut|barber|fade|taper|buzz cut|trim|hair style|hairstyle|cut my hair|mexicuts)\b/i.test(
        text,
      ) &&
        /\b(?:want|need|after|price|cost|describe|book|slots?|spots?|open|available|do you|how|what|can|could|when|where)\b/i.test(
          text,
        )) ||
      /\b(?:booking link|book me in|can i book(?=\s*[?!.]*$)|link to book|where (?:to|can i) book|any (?:free )?(?:slots|spots) (?:today|tomorrow))\b/i.test(
        text,
      ) ||
      ((context || keep.length) &&
        /^(?:(?:can we (?:do|make it)|how about|what about|is|at|around|after|before|on|maybe|yeah|yep|yes|ok|sounds good|perfect|see you|i.m running|i.m outside|running late|can.t make it|can i reschedule|what time|how much|what days?|what.s the address|when are you free|where are you located|can i pay|cash|card)\b|(?:mon|tues?|wed|thurs?|fri|sat|sun)(?:day)?\b|tomorrow\b|today\b|\d{1,2}[:. ]?\d{0,2}\s*(?:am|pm)\b)/i.test(
          text,
        ) &&
        /\b(?:time|free|available|cash|card|late|outside|reschedule|how much|address|located|tomorrow|today|(?:mon|tues?|wed|thurs?|fri|sat|sun)(?:day)?|\d+(?:am|pm)|am|pm|minutes?|mins?)\b/i.test(
          text,
        ))
    )
      keep.push(text);
  }
  return keep.join(" ");
}

export function clientDMs({
  file,
  native,
  invoke = homeInbox,
  now = Date.now,
  messages = false,
  urgentClient = async () => false,
  callDuringCut,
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
  state.archived ??= {};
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
        ...(t.verifiedVisit ? { verifiedVisit: true } : {}),
        name: t.name,
        platform: t.platform,
      });
    if (entries.length > 30) entries.splice(0, entries.length - 30);
  }
  function inbound(t) {
    if (t.hiddenPreview) return;
    remember(t, "in", t.text, t.messageId || t.sourceId || t.id, t.created);
  }
  // Re-filter legacy work logs so old generic DMs do not resurface.
  for (const [key, log] of Object.entries(state.transcripts)) {
    const clean = [];
    for (const line of log) {
      const text =
        line.direction === "out"
          ? line.text
          : workText(line.text, !!clean.length);
      if (text || line.verifiedVisit)
        clean.push({ ...line, text: text || line.text });
    }
    state.transcripts[key] = clean;
  }
  state.tickets = state.tickets.filter((t) => {
    if (t.hiddenPreview || t.verifiedVisit) return true;
    const text = workText(t.text, !!state.transcripts[thread(t)]?.length);
    if (!text) return false;
    if (text !== t.text) {
      t.previewHash ??= digest(t.text);
      t.text = text;
    }
    return true;
  });
  for (const t of state.tickets) inbound(t);
  const sending = new Set();
  // Opaque versioned reply handles. Never expose provider keys to a client.
  const live = new Map();
  function route(platform, section, row) {
    return {
      platform,
      section,
      key: row.key,
      name: row.name,
      messageId: row.messageId,
      version: digest(
        JSON.stringify([
          platform,
          section,
          row.key,
          row.name,
          row.messageId || row.text,
          !!row.outgoing,
        ]),
      ),
    };
  }
  async function scan(platform, section) {
    const channel = platform + " " + section;
    // Keep the previous snapshot usable until the provider finishes reading.
    // The send path independently re-reads the exact conversation.
    let list;
    try {
      list = JSON.parse(await invoke({ op: "scanSocial", platform, section }));
    } catch {
      list = null;
    }
    for (const [key, value] of live)
      if (value.platform === platform && value.section === section)
        live.delete(key);
    if (!Array.isArray(list)) {
      health[channel] = list === null ? "offline" : "unavailable";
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
      // Instagram can hide the entire preview behind a message count,
      // even when WebKit exposes no accessible unread badge.
      const hiddenPreview =
        platform === "Instagram" &&
        /^(?:[1-9]\d*\+? new messages?|new message)$/i.test(row.text.trim());
      const key = digest(row.key),
        hash = digest(row.messageId || row.text);
      // An unread transition is evidence of a repeated identical preview.
      const flags = ((state.unread ??= {})[channel] ??= {});
      const repeated =
        !row.messageId && flags[key] === false && row.unread === true;
      flags[key] = !!row.unread;
      const conversation = thread({ platform, key: row.key });
      if (
        !hiddenPreview &&
        section !== "Requests" &&
        (platform !== "iMessage" || row.messageId) &&
        !/^Message request accepted\./.test(row.text)
      )
        live.set(conversation, route(platform, section, row));
      const old = seen[key];
      // Recover a recent missed count once after upgrading an existing inbox.
      const counts = (state.instagramCounts ??= {});
      const recover =
        hiddenPreview &&
        old === hash &&
        !counts[channel + key] &&
        /^(?:now|just now|\d+\s*s|(?:[0-9]|[12]\d)\s*m)$/i.test(row.time || "");
      if (hiddenPreview) counts[channel + key] = true;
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
      if (!existing && (initial || (old === hash && !repeated && !recover)))
        continue;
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
      const pending = state.tickets.find(
        (t) =>
          t.platform === platform &&
          t.key === row.key &&
          t.name === row.name &&
          !t.used,
      );
      const revealed = !hiddenPreview && pending?.hiddenPreview && pending;
      const recent = state.transcripts[conversation]?.at(-1);
      const context = !!(recent && now() - recent.created < 6 * 3600000);
      const clean = hiddenPreview ? "" : workText(row.text, context);
      const followUp =
        pending && !row.unread && !hiddenPreview && !priority(row.text);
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
      if (
        section !== "Requests" &&
        !old &&
        !row.time &&
        !row.unread &&
        !hiddenPreview
      )
        continue;
      if (platform === "TikTok" && section !== "Requests" && !row.unread)
        continue;
      let level = hiddenPreview || clean ? priority(clean) || "alert" : null;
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
      if (!level) continue;
      // A revealed preview is the same Instagram message. Ignore replays
      // of an existing provider ID, including after a service restart.
      const replay = row.messageId && state.transcripts[conversation]?.some((x) => x.id === row.messageId);
      const waking = state.archived[conversation] && !revealed && !replay && !existing;
      if (waking) delete state.archived[conversation];
      state.tickets.unshift({
        id: revealed?.id || randomUUID(),
        platform,
        section,
        key: row.key,
        messageId: row.messageId,
        name: row.name,
        text: hiddenPreview ? row.text : clean || row.text,
        ...(clean && clean !== row.text
          ? { previewHash: digest(row.text) }
          : {}),
        ...(hiddenPreview ? { hiddenPreview: true } : {}),
        ...(!clean && level === "call" ? { verifiedVisit: true } : {}),
        level,
        created: platform === "iMessage" ? row.created : now(),
        notified:
          existing ||
          !!(followUp && pending.notified && !waking) ||
          !!(
            revealed?.notified &&
            !row.unread &&
            now() - revealed.created < 1800000
          ),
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
        if (t.notified || t.used || state.archived[thread(t)] || now() - t.created > 1800000) continue;
        const urgent = t.level === "call";
        // Claim before delivery. A restart or uncertain APNs result must not ring twice.
        if (urgent && callDuringCut && native.callsReady?.() && !t.callAttempted &&
            now() >= t.created && now() - t.created < 120000 &&
            (!state.lastCall || now() - state.lastCall >= 180000)) {
          t.callAttempted = true;
          save();
          if (await callDuringCut(t.id).catch(()=>false)) {
            state.lastCall = now();
            t.notified = true;
            save();
            continue;
          }
        }
        const body =
          "MexiCuts · " +
          t.platform +
          (t.hiddenPreview
            ? " · New messages."
            : urgent
              ? " · Urgent client request."
              : " · Client enquiry.") +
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
  async function reveal(id) {
    const t = state.tickets.find(
      (t) =>
        t.id === id && !t.used && t.hiddenPreview && t.platform === "Instagram",
    );
    if (!t || t.section === "Requests")
      return { message: "Check the request in Instagram." };
    await invoke({
      op: "inspectSocial",
      platform: t.platform,
      section: t.section,
      key: t.key,
      name: t.name,
      reveal: true,
    });
    if (!busy) await tick();
    return {
      message:
        "Instagram hasn’t shown the latest message yet. Refresh in a moment.",
    };
  }
  // Each send changes the sidebar preview, including follow-ups. Retire the
  // old address synchronously and only restore it for the exact outgoing echo.
  // The scheduled scan handles other changes. Never repeat a send.
  async function reconnectTikTok(t, body) {
    const conversation = thread(t);
    live.delete(conversation);
    const last = state.transcripts[conversation]?.at(-1);
    const rows = JSON.parse(
      await invoke({ op: "scanSocial", platform: "TikTok", section: "Primary" }),
    ).filter((row) => row.key === t.key);
    const row = rows[0];
    if (
      rows.length === 1 && row.name === t.name && !row.unread &&
      [body, "You: " + body].map((x) => x.replace(/\s+/g, " ").trim()).includes(row.text) &&
      last === state.transcripts[conversation]?.at(-1) &&
      !state.tickets.some((x) => !x.used && thread(x) === conversation)
    ) live.set(conversation, route("TikTok", "Primary", row));
  }
  function manualReply(id, body) {
    if (typeof id === "string" && id.startsWith("chat-")) {
      const found = [...live.entries()].find(
        ([, r]) => "chat-" + r.version === id,
      );
      if (
        !found ||
        typeof body !== "string" ||
        !body.trim() ||
        body.length > 1000 ||
        /[\x00-\x09\x0b-\x1f\u202a-\u202e\u2066-\u2069]/.test(body)
      )
        return { message: "Refresh this chat before sending." };
      const [conversation, r] = found,
        last = state.transcripts[conversation]?.at(-1);
      if (
        !last ||
        last.name !== r.name ||
        last.status === "Check delivery" ||
        state.tickets.some((t) => !t.used && thread(t) === conversation)
      )
        return { message: "Check the latest message before replying." };
      const lock = r.platform + ":" + r.key;
      return {
        message: "Send via " + r.platform + " to " + r.name + "?",
        privateMessage: true,
        run: async () => {
          const stale = "Conversation changed. Nothing sent.";
          if (
            sending.has(lock) ||
            last !== state.transcripts[conversation]?.at(-1) ||
            live.get(conversation)?.version !== r.version
          )
            return stale;
          sending.add(lock);
          let result,
            attempted = false;
          try {
            const { platform, section } = r;
            const rows = JSON.parse(
              await invoke({ op: "scanSocial", platform, section }),
            ).filter((x) => x.key === r.key);
            if (
              rows.length !== 1 ||
              route(platform, section, rows[0]).version !== r.version ||
              last !== state.transcripts[conversation]?.at(-1) ||
              state.tickets.some((t) => !t.used && thread(t) === conversation)
            )
              return stale;
            const row = rows[0];
            if (platform === "iMessage" && !/^\+[1-9]\d{6,14}$/.test(r.key))
              return stale;
            attempted = true;
            result = await invoke(
              platform === "iMessage" && row.outgoing
                ? { op: "send", platform, to: r.key, body }
                : { ...r, op: "sendSocial", text: row.text, body },
            );
          } catch {
            result = attempted ? "Check delivery before retrying." : stale;
          } finally {
            sending.delete(lock);
          }
          if (!/nothing sent/i.test(result)) {
            remember(
              r,
              "out",
              body,
              randomUUID(),
              now(),
              /submitted|appeared/i.test(result)
                ? "Submitted · delivery unverified"
                : "Check delivery",
            );
            save();
            if (r.platform === "TikTok" && /submitted|appeared/i.test(result))
              void reconnectTikTok(r, body).catch(() => {});
          }
          return result;
        },
      };
    }
    const t = state.tickets.find(
      (t) => t.id === id && !t.used && now() - t.created < 7 * 86400000,
    );
    if (!t)
      return {
        message: "This message changed or was handled. Refresh the inbox.",
      };
    if (t.hiddenPreview)
      return {
        message:
          "Open this chat in Instagram, then refresh MexiSuite to verify the latest message before replying.",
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
          if (t.previewHash) {
            const rows = JSON.parse(
              await invoke({
                op: "scanSocial",
                platform: t.platform,
                section: t.section,
              }),
            ).filter((x) => x.key === t.key);
            if (rows.length !== 1 || digest(rows[0].text) !== t.previewHash)
              response = "Conversation changed. Nothing sent.";
            else request.text = rows[0].text;
          }
          if (!response && t.platform === "TikTok" && request.acceptRequest) {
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
          } else if (!response) response = await invoke(request);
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
          if (t.platform === "TikTok" && /submitted|appeared/i.test(response))
            void reconnectTikTok(t, body).catch(() => {}); // regular poll remains the fallback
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
          hidden: !!t.hiddenPreview,
          id,
          name,
          platform,
          text: t.hiddenPreview ? "New Instagram messages" : text,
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
            replyID:
              live.get(conversation)?.name === last.name &&
              last.status !== "Check delivery"
                ? "chat-" + live.get(conversation).version
                : undefined,
            name: last.name,
            platform: last.platform,
            level: "history",
            created: last.created,
            text: last.text,
            history: log.map(({ id, ...entry }) => entry),
          },
        ];
      })
      .sort((a, b) => b.created - a.created);
    // "archive" is the legacy history list. Explicit filing is independent
    // of ticket status, so archived chats can still be opened and replied to.
    for (const row of [...items, ...archive])
      if (state.archived[row.conversation]) row.archived = true;
    return { items, offline, archive };
  }
  function setArchived({ rows, archive }) {
    const current = queue();
    const directory = new Map([...current.items, ...current.archive].map(r => [r.conversation, r]));
    const changed = "The conversation changed. Check the latest message first.";
    if (typeof archive !== "boolean" || !Array.isArray(rows) || !rows.length ||
        rows.length > directory.size || new Set(rows.map(r => r?.conversation)).size !== rows.length)
      return changed;
    // Validate the entire group before writing. A stale tap must never
    // hide a newer incoming ticket on another linked channel.
    for (const row of rows) {
      const now = directory.get(row?.conversation);
      if (!now || row.id !== now.id || row.created !== now.created ||
          row.archived !== !!now.archived) return changed;
    }
    const previous = state.archived;
    state.archived = {...previous};
    for (const {conversation} of rows) {
      if (archive) state.archived[conversation] = true;
      else delete state.archived[conversation];
    }
    try { save(); } catch (e) { state.archived = previous; throw e; }
    return null;
  }
  function dismiss(id) {
    const ticket = state.tickets.find((t) => t.id === id && !t.used);
    if (!ticket) throw Error("Refresh this conversation.");
    ticket.used = true;
    save();
    return { ok: true };
  }
  return { tick, reveal, plan, manualReply, health, queue, setArchived, dismiss };
}
