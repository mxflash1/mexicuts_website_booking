import { randomUUID } from "node:crypto";
import { homeInbox } from "./inbox.mjs";
import { mobile, twilio } from "./service.mjs";

const note = (message) => ({ message, privateMessage: true });
const key = (s) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’' -]/g, "");
const number = (value) =>
  /^(?:\+?61|0)[ ()-]*4[\d ()-]+$/.test(value) ? mobile(value) : null;

// Recognise only direct owner commands. Never infer message text from history.
export function messageCommand(raw) {
  const q = raw
    .trim()
    .replace(/^(?:hey )?(?:jarvis|mexi ?cuts(?: assistant)?)[, ]+/i, "")
    .replace(/^(?:(?:can|could|would|will) you )?(?:please )?/i, "");
  let match = q.match(
    /^(?:send (?:an? )?)?(i[ -]?message|text message|text|sms|message) (?:to )?(.+)$/is,
  );
  if (!match) {
    const afterName = q.match(
      /^send (.+?) (?:an? )?(i[ -]?message|text message|text|sms|message)(?=$|[,:.?! ]|$)(.*)$/is,
    );
    if (afterName) match = [q, afterName[2], afterName[1] + afterName[3]];
  }
  if (!match) return null;
  const parts = match[2].match(
    /^(.+?)(?:,?\s+(?:saying|that says|saying that|that reads|and say|to say|say)\b[:,]?\s*|:\s*|,\s+)([\s\S]*)$/i,
  );
  let target = (parts?.[1] ?? match[2]).trim().replace(/[?.!]+$/, "");
  if (/^(?:me|them|him|her|us|my|the|a|an|to)\b/i.test(target)) return null;
  if (/^[+]|@/.test(target) && /^i[ -]?message$/i.test(match[1])) return null; // Existing literal-address handler.
  if (
    /\b(?:instagram|tik[ -]?tok|whatsapp|facebook|messenger|email)\b/i.test(
      target,
    )
  )
    return null;
  let channel = /^text|sms/i.test(match[1]) ? "SMS" : "iMessage";
  target = target.replace(
    / (?:via|on|by|using|through) (i[ -]?message|sms|text)$/i,
    (_, name) => {
      channel = /^i/i.test(name) ? "iMessage" : "SMS";
      return "";
    },
  );
  return { target, channel, body: parts?.[2].trim() || "" };
}

export function clientMessages({
  snapshot,
  invoke = homeInbox,
  provider = twilio,
  clock = Date.now,
}) {
  const drafts = new Map(),
    attempted = new Map();
  async function resolve(target) {
    const { bookings } = await snapshot();
    const query = key(target);
    const rows = bookings.filter((b) => {
      if (b.status !== "approved" || !b.name || !b.phone) return false;
      return (
        key(b.name) === query ||
        (!/\s/.test(target) && key(b.name.trim().split(/\s/)[0]) === query)
      );
    });
    const identities = new Map(
      rows.map((b) => [key(b.name) + ":" + number(b.phone), b]),
    );
    if (identities.size !== 1) return null;
    const b = rows[0],
      to = number(b.phone);
    return to ? { name: b.name, to } : null;
  }
  return async function plan(input, uid, proposed) {
    for (const [id, d] of drafts) if (d.until <= clock()) drafts.delete(id);
    const draft = drafts.get(input.socialId);
    if (input.socialId && !draft) return null;
    const command = draft || proposed || messageCommand(input.message);
    if (!command) return null;
    if (input.privateInbox !== true)
      return note("Open MexiSuite Assistant to review private messages.");
    if (draft && draft.uid !== uid)
      return note("Ask again for a fresh message preview.");
    const { target, channel } = command;
    let body = command.body;
    if (draft) {
      drafts.delete(input.socialId);
      if (
        /^(?:cancel|dismiss|skip|no|never mind)[.!?]*$/i.test(
          input.message.trim(),
        )
      )
        return note("Nothing sent.");
      body = input.message
        .trim()
        .match(/^(?:reply|say|send)(?:\s*:\s*|\s+)(.+)$/is)?.[1]
        ?.trim();
    }
    const person = await resolve(target);
    if (!person || (draft && person.to !== draft.to))
      return note(
        "I couldn’t verify one mobile number for that client. Use their full name from Admin. Nothing sent.",
      );
    const { name, to } = person;
    if (!body) {
      const socialId = randomUUID();
      drafts.set(socialId, {
        uid,
        target,
        channel,
        to,
        until: clock() + 300000,
      });
      return {
        ...note(
          "What should I send " +
            name +
            " by " +
            channel +
            "? Say “Reply” followed by your exact message.",
        ),
        socialId,
      };
    }
    if (body.length > 1000 || /[\x00\u202a-\u202e\u2066-\u2069]/.test(body))
      return note("Use a plain message of up to 1,000 characters.");
    return {
      ...note("Send " + channel + " to " + name + " (" + to + ")?\n\n" + body),
      confirmLabel: "Send " + channel,
      async run() {
        const latest = await resolve(target);
        if (latest?.to !== to || latest?.name !== name)
          return "The booking contact changed. Nothing sent.";
        if (channel === "iMessage") {
          for (const [key, until] of attempted)
            if (until <= clock()) attempted.delete(key);
          const key = JSON.stringify([to, body]);
          if (attempted.has(key))
            return "Already attempted. Check delivery in Messages before retrying.";
          attempted.set(key, clock() + 300000);
          return invoke({ platform: channel, op: "send", to, body });
        }
        const sms = await provider();
        if ((await sms.inbox(null)).some((m) => m.from === to && m.blocked))
          return "Client opted out. Nothing sent.";
        const sent = await sms.sms(to, body);
        return sent.sid && !["failed", "undelivered"].includes(sent.status)
          ? "SMS submitted to MexiCuts. Delivery is unverified."
          : "SMS submission failed. Check the conversation.";
      },
    };
  };
}
