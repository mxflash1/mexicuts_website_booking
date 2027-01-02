// Trusted owner route only. Keep routing keys, access tokens and non-client
// conversations out of the app and the model's context.
import { createHash } from "node:crypto";
import { priority, replyWords } from "./client-dms.mjs";
import { isUrgent, customerMatch } from "./service.mjs";

export function needsReply(item, data, now) {
  if (item.blocked) return false;
  const body = item.body.trim().replace(/’/g, "'");
  if (
    /^(?:thanks?(?: you)?|cheers|all good|ok(?:ay)?|see you then|perfect|no worries|sounds good|sweet|yep|👍)(?: mate| bro)?[.!\s👍]*$/iu.test(
      body,
    ) ||
    /\b(?:verification code|one.time (?:code|password)|unsubscribe|don't need|wrong number|no need to reply)\b/i.test(
      body,
    )
  )
    return false;
  if (data && isUrgent(item, data, now)) return true;
  if (priority(body)) return true;
  // The dedicated shop number also receives short replies to prior questions.
  return !/\b(?:soccer|football practice|homework|assignment|beach|gaming|party tonight|maths class)\b/i.test(
    body,
  );
}

export async function suiteSnapshot({
  clientInbox,
  assistant,
  snapshot,
  now = new Date(),
}) {
  const [messages, data] = await Promise.all([
    assistant.handle("suite-texts").catch(() => null),
    snapshot().catch(() => null),
  ]);
  const { items, offline, archive } = clientInbox.queue();
  if (!messages) offline.push("SMS");
  if (!data) offline.push("Booking matches");
  for (const item of messages || []) {
    if (!needsReply(item, data, now)) continue;
    const match = customerMatch(item, data);
    items.push({
      id: item.id,
      platform: "SMS",
      conversation: createHash("sha256")
        .update("SMS:" + item.from)
        .digest("hex"),
      history: item.history || [],
      name:
        (match && match !== "Unverified number" ? match + " · " : "") +
        item.from,
      text: item.body,
      level: data && isUrgent(item, data, now) ? "call" : "alert",
      created: Date.parse(item.date) || 0,
    });
  }
  items.sort(
    (a, b) =>
      Number(b.level === "call") - Number(a.level === "call") ||
      b.created - a.created,
  );
  return { items, offline, archive };
}

// The push contains only a message ID. Re-read the latest inbound thread
// before the preview and let the confirmed reply handler verify it again.
export async function smsCallPlan({ assistant, snapshot }, id, text) {
  if (!/^(?:SM|MM)[a-f0-9]{32}$/i.test(id || "")) return null;
  const rows = await assistant.handle("suite-texts");
  const item = rows.find((m) => m.id === id && !m.blocked);
  if (!item)
    return {
      privateMessage: true,
      message: "That text has changed or was handled. Nothing sent.",
    };
  const match = customerMatch(item, await snapshot().catch(() => null));
  const name = match.startsWith("Booking match")
    ? match.replace("Booking match · ", "")
    : "client ending in " + item.from.slice(-4);
  const context = { privateMessage: true, socialId: id };
  if (text === "Review client DM")
    return {
      ...context,
      message:
        name +
        " texted, “" +
        item.body.slice(0, 800) +
        "”. What should I reply? Say Reply followed by the exact words.",
    };
  const body = replyWords(text.trim());
  if (!body || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(body))
    return {
      ...context,
      message: "Say Reply followed by your message, or Cancel.",
    };
  return {
    ...context,
    message: "Send to " + name + " by SMS? “" + body + "”",
    confirmLabel: "Send reply",
    run: async () => {
      const result = await assistant.handle("reply", {
        id,
        text: body,
        confirmed: true,
      });
      return result.ok && !["failed", "undelivered"].includes(result.status)
        ? "Reply submitted by SMS."
        : "Delivery is uncertain. Check the conversation.";
    },
  };
}
