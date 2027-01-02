import { personalAnswer } from "../helper.mjs";
import { readdir, readFile, stat, mkdir } from "node:fs/promises";
import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { createHash, randomBytes } from "node:crypto";
import { GoogleAuth } from "google-auth-library";
import push from "web-push";
import { jarvis } from "../jarvis.mjs";
import { brisbaneDate, minutes } from "../model.mjs";

const home = homedir();
const vault = join(home, "Desktop/Coding/second brain/second brain/Projects");
const dir = join(home, ".local/share/mexicuts-voice/personal");
const ownerHash =
  "b85acd4b1caf5cdde818a59b4f81f1a75cad45fc94c0e2c88797ec810da23ed6";
export function owner(user) {
  return (
    user?.admin === true &&
    createHash("sha256")
      .update(user.email || "")
      .digest("hex") === ownerHash
  );
}
export function mobile(value) {
  const digits = String(value)
    .split("@")[0]
    .replace(/\D/g, "")
    .replace(/^614/, "04");
  return /^04\d{8}$/.test(digits) ? "+61" + digits.slice(1) : null;
}
export async function projects(root = vault) {
  const items = [];
  for (const folder of [root, join(root, "Mexi Cuts")]) {
    const files = await readdir(folder, { withFileTypes: true }).catch(
      () => [],
    );
    for (const f of files.filter((f) => f.isFile() && f.name.endsWith(".md"))) {
      const file = join(folder, f.name);
      const modified = (await stat(file)).mtimeMs;
      const note = await readFile(file, "utf8");
      const entries = [
        ...note.matchAll(/^(?:[-*] |#{2,4} )\**(20\d\d-\d\d-\d\d)\b([^\n]+)/gm),
      ].sort((a, b) => b[1].localeCompare(a[1]) || b.index - a.index);
      const last = entries.find((x) => x[1] <= brisbaneDate());
      if (!last) continue;
      const title = note.match(/^# (.+)/m)?.[1] || f.name.slice(0, -3);
      const summary = last[2]
        .replace(/^[* —–:-]+/, "")
        .replace(/[*`]/g, "")
        .replace(/\/Users\/\S+/g, "…")
        .slice(0, 235);
      items.push({ title, date: last[1], summary, modified });
    }
  }
  return items
    .sort((a, b) => b.date.localeCompare(a.date) || b.modified - a.modified)
    .slice(0, 12);
}
export function threads(messages, number, accountOwner) {
  const latest = new Map();
  for (const m of [...messages].sort(
    (a, b) => Date.parse(b.date_created) - Date.parse(a.date_created),
  )) {
    const inbound = m.direction === "inbound" && m.to === number;
    if (!inbound && m.from !== number) continue;
    const peer = inbound ? m.from : m.to;
    if (
      !/^\+\d{8,15}$/.test(peer) ||
      peer === accountOwner ||
      peer === number ||
      latest.has(peer)
    )
      continue;
    latest.set(
      peer,
      inbound
        ? {
            id: m.sid,
            from: peer,
            body: m.body || "(Media message)",
            date: m.date_created,
            blocked:
              /^\s*(stop(all)?|unsubscribe|cancel|end|quit|revoke|optout|start|help)\s*[.!]?\s*$/i.test(
                m.body || "",
              ),
          }
        : null,
    );
  }
  return [...latest.values()].filter(Boolean).map(item=>{
    const history=messages.filter(m=>m.sid!==item.id && Date.parse(m.date_created)<=Date.parse(item.date) &&
      ((m.direction==="inbound"&&m.from===item.from&&m.to===number)||(m.from===number&&m.to===item.from)))
      .sort((a,b)=>Date.parse(a.date_created)-Date.parse(b.date_created)).slice(-20)
      .map(m=>({direction:m.direction==="inbound"?"in":"out",text:m.body||"(Media message)",created:Date.parse(m.date_created),status:m.status}));
    return history.length?{...item,history}:item;
  });
}
export function customerMatch(item, data) {
  const phone = mobile(item.from);
  if (!data || !phone || item.blocked) return "";
  const matches = data.bookings.filter((b) => mobile(b.phone) === phone);
  if (!matches.length) return "Unverified number";
  const names = [
    ...new Set(matches.map((b) => b.name?.trim()).filter(Boolean)),
  ];
  return names.length === 1 ? "Booking match · " + names[0] : "Number on file";
}
export function isUrgent(item, data, now) {
  if (
    !mobile(item.from) ||
    item.blocked ||
    !/(?:running late|running behind|cant make|can't make|cannot make|cancel|locked out|outside|lost|delayed|urgent|emergency|where are you|at the door|minutes? late)/i.test(
      item.body.replace(/’/g, "'"),
    ) ||
    /\b(?:not urgent|no rush|tomorrow|next week)\b/i.test(item.body)
  )
    return false;
  return data.bookings.some((b) => {
    if (
      b.status !== "approved" ||
      mobile(b.phone) !== mobile(item.from) ||
      !b.timeSlot.startsWith(data.today + " ")
    )
      return false;
    const diff =
      (Date.parse(data.today + "T00:00:00+10:00") - now) / 60000 +
      minutes(b.timeSlot.slice(11));
    return diff >= -30 && diff <= 120;
  });
}
let credentials;
async function connect() {
  const auth = new GoogleAuth({
    keyFilename:
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      join(
        home,
        ".config/firebase/matias_oliverac_outlook.com_application_default_credentials.json",
      ),
    scopes: ["https://www.googleapis.com/auth/cloud-platform"],
  });
  const c = await auth.getClient();
  const [sid, key, number] = await Promise.all(
    ["ACCOUNT_SID", "AUTH_TOKEN", "PHONE_NUMBER"].map(async (n) =>
      Buffer.from(
        (
          await c.request({
            url:
              "https://secretmanager.googleapis.com/v1/projects/mexicuts-booking/secrets/TWILIO_" +
              n +
              "/versions/latest:access",
            timeout: 10000,
          })
        ).data.payload.data,
        "base64",
      )
        .toString()
        .trim(),
    ),
  );
  async function request(path, form) {
    const res = await fetch(
      "https://api.twilio.com/2010-04-01/Accounts/" + sid + "/" + path,
      {
        method: form ? "POST" : "GET",
        headers: {
          Authorization:
            "Basic " + Buffer.from(sid + ":" + key).toString("base64"),
        },
        body: form ? new URLSearchParams(form) : undefined,
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!res.ok) throw Error("Twilio request failed");
    return res.json();
  }
  return {
    number,
    async commands(myPhone) {
      const result = await request(
        "Messages.json?" +
          new URLSearchParams({ From: myPhone, To: number, PageSize: "10" }),
      );
      return result.messages.filter(
        (m) =>
          m.direction === "inbound" && m.from === myPhone && m.to === number,
      );
    },
    async inbox(myPhone, limit = 200, since) {
      const params = new URLSearchParams({ PageSize: String(limit) });
      if (since)
        params.set("DateSent>", new Date(since).toISOString().slice(0, 10));
      const result = await request("Messages.json?" + params);
      return threads(result.messages, number, myPhone);
    },
    sms(to, body) {
      return request("Messages.json", { From: number, To: to, Body: body });
    },
  };
}
export async function twilio() {
  credentials ??= connect().catch((e) => {
    credentials = null;
    throw e;
  });
  return credentials;
}
export function validPush(s) {
  try {
    const u = new URL(s.endpoint);
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      [
        "web.push.apple.com",
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
      ].includes(u.hostname) &&
      !!s.keys?.auth &&
      !!s.keys?.p256dh
    );
  } catch {
    return false;
  }
}
export async function personal({
  manualOnly = false,
  smsEnabled = true,
  snapshot,
  phone = null,
  provider = twilio,
  folder = dir,
  native,
}) {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, "state.json");
  const state = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : {
        keys: push.generateVAPIDKeys(),
        devices: [],
        seen: [],
        handled: {},
        since: Date.now(),
      };
  // Pausing alerts changes state.since, but must not clear the inbox.
  state.inboxSince ??= state.since;
  function save() {
    writeFileSync(file + ".tmp", JSON.stringify(state), { mode: 0o600 });
  }
  function persist() {
    save();
    renameSync(file + ".tmp", file);
  }
  persist();
  const devices = () => state.devices;
  async function notify(body) {
    for (const sub of [...devices()]) {
      try {
        await push.sendNotification(sub, JSON.stringify({ body }), {
          TTL: 3600,
          timeout: 10000,
          vapidDetails: { subject: "https://mexicuts.au", ...state.keys },
        });
      } catch (e) {
        if ([410, 404].includes(e.statusCode)) {
          state.devices = devices().filter((d) => d.endpoint !== sub.endpoint);
          persist();
        }
      }
    }
  }
  async function inbox(limit) {
    if (!smsEnabled) return [];
    const api = await provider();
    return (await api.inbox(phone, limit, state.inboxSince)).filter(
      (m) => Date.parse(m.date) > state.inboxSince && !state.handled[m.id],
    );
  }
  // An alert grants one short-lived reply to one exact inbound message.
  // Never take a recipient from SMS text, or interpret a bare "yes" as consent.
  async function ownerReplies(now) {
    state.tickets = (state.tickets || []).filter(
      (t) => +now < t.expires && !state.handled[t.id],
    );
    if (!state.tickets.length || !phone) return;
    const api = await provider();
    if (!api.commands) return;
    const commands = await api.commands(phone);
    for (const command of commands) {
      const match = /^SEND\s+([0-9A-F]{8})\s+([\s\S]{1,1000})$/i.exec(
        command.body?.trim(),
      );
      if (!match || command.from !== phone || command.direction !== "inbound")
        continue;
      const ticket = state.tickets.find(
        (t) =>
          t.code === match[1].toUpperCase() &&
          Date.parse(command.date_created) >= t.created - 1000,
      );
      if (!ticket || state.paused) continue;
      state.tickets = state.tickets.filter((t) => t !== ticket);
      persist();
      let result;
      try {
        await handle("reply", {
          id: ticket.id,
          text: match[2],
          confirmed: true,
        });
        result = "Reply submitted for delivery.";
      } catch {
        result =
          "Could not verify that reply. Check the latest conversation before trying again.";
      }
      await api.sms(phone, "Jarvis: " + result);
    }
  }
  let running = false;
  async function tick(now = new Date()) {
    if (running || (!devices().length && !phone) || state.paused) return;
    running = true;
    try {
      const date = brisbaneDate(now),
        hour = Number(
          new Intl.DateTimeFormat("en-AU", {
            timeZone: "Australia/Brisbane",
            hour: "2-digit",
            hourCycle: "h23",
          }).format(now),
        );
      const link =
        "https://moliveracervantes-k6xvkl2.tail4df70c.ts.net:8443/jarvis/";
      if (hour >= 8 && hour < 10 && state.daily !== date) {
        const data = await snapshot();
        const work = await projects();
        const summary = jarvis("Brief me", data).message.split(" Next up")[0];
        state.daily = date;
        state.briefChecks = Object.fromEntries(Object.entries(state.briefChecks || {}).slice(-30));
        const audit=state.briefChecks[date] ??= {attempts:0};
        audit.attempts++;
        audit.started=Date.now();
        persist();
        if (await native?.post("alert", "Your morning briefing is ready.")) { audit.apnsAccepted=true; persist(); }
        else if (devices().length) await notify("Your morning briefing is ready.");
        else if (phone && smsEnabled)
          await (
            await provider()
          ).sms(
            phone,
            "Jarvis: " +
              summary +
              (work[0] ? " Latest project: " + work[0].title + "." : "") +
              " " +
              link,
          );
      }
      if (!smsEnabled) return;
      if (!manualOnly) await ownerReplies(now).catch(() =>
        console.warn("Jarvis SMS response check unavailable"),
      );
      const list = await inbox(30);
      if(manualOnly){state.smsCheckedAt=Date.now();persist();}
      let fresh = list.filter(
        (m) =>
          !m.blocked &&
          Date.parse(m.date) > state.since &&
          now - Date.parse(m.date) < 3600000 &&
          !state.seen.includes(m.id),
      );
      if (!fresh.length || state.paused) return;
      const data = await snapshot().catch(() => null);
      if (state.paused) return;

      const remember=items=>{
        state.seen=[...items.map(m=>m.id),...state.seen].slice(0,400);
        persist();
      };
      if(!manualOnly) remember(fresh);
      const {needsReply} = await import("./suite.mjs");
      if(manualOnly) remember(fresh.filter(m=>!needsReply(m,data,now)));
      fresh = fresh.filter(m=>needsReply(m,data,now));
      if(!fresh.length) return;
      const alert = "New MexiCuts text. Tap to review and reply.";
      if(manualOnly) {
        for(const item of fresh) {
          if(await native?.post("alert",alert,item.id,{suiteOnly:true})) remember([item]);
          else if(devices().length) {await notify(alert);remember([item]);}
        }
        return;
      }
      if(await native?.post("alert",alert,fresh[0].id)) return;
      if(devices().length) await notify(alert);
      else if(phone) {
        const api = await provider();
        for (const m of fresh.slice(0, 3)) {
          if (state.paused || state.handled[m.id]) continue;
          const code = randomBytes(4).toString("hex").toUpperCase();
          state.tickets.push({
            id: m.id,
            code,
            created: +now,
            expires: +now + 15 * 60000,
          });
          persist();
          const preview = m.body.replace(/\s+/g, " ").slice(0, 140);
          const text =
            "Jarvis · client ending " +
            m.from.slice(-4) +
            ": “" +
            preview +
            (m.body.length > 140 ? "…" : "") +
            "”\nReply in 15 min with SEND " +
            code +
            " followed by your exact message. Or open " +
            link;
          await api
            .sms(phone, text)
            .catch(() => console.warn("Jarvis alert unavailable"));
        }
      }
    } finally {
      running = false;
    }
  }
  async function handle(op, b = {}, user = {}) {
    if (!smsEnabled) {
      if (op === "suite-texts") return [];
      if (["reply","draft","dismiss"].includes(op)) throw Error("Business SMS is disabled.");
    }
    const myPhone = phone || mobile(user.email);
    if (op === "pause" && typeof b.paused === "boolean") {
      state.paused = b.paused;
      state.tickets = [];
      state.since = Date.now();
      persist();
      return { ok: true };
    }
    if (op === "suite-texts") return inbox();
    if (op === "today") {
      const [shop, work, mail] = await Promise.allSettled([
        snapshot(),
        projects(),
        inbox(),
      ]);
      const data = shop.value;
      const list = (mail.value || []).filter((m) => m.from !== myPhone);
      const pending = data?.bookings.filter(
        (b) => b.status === "pending" && b.timeSlot.startsWith(data.today),
      ).length;
      const gap = data && jarvis("walk-in", data).message;
      return {
        ...(b.desktop ? {day: data?.today ?? brisbaneDate(),
          bookings: data?.bookings.map(({timeSlot,status,service,price})=>({timeSlot,status,service,price})) ?? null} : {}),
        brief: data
          ? jarvis("brief me", data).message
          : "Bookings unavailable.",
        gap,
        requests:
          data?.bookings
            .filter(
              (b) =>
                b.status === "pending" && b.timeSlot.slice(0, 10) >= data.today,
            )
            .map(({ name, timeSlot }) => ({ name, timeSlot })) ?? null,
        projects: work.value || [],
        messages: list.map((m) => ({
          ...m,
          customerMatch: customerMatch(m, data),
        })),
        inboxOnline: mail.status === "fulfilled",
        key: state.keys.publicKey,
        paused: !!state.paused,
        alerts: !!phone,
        opportunity: list.length
          ? "Review " +
            list.length +
            " incoming text" +
            (list.length === 1 ? "" : "s") +
            " before the next cut."
          : pending
            ? "Review pending appointments before offering more times."
            : gap?.startsWith("The first")
              ? "Check the waitlist before offering the open time publicly."
              : null,
      };
    }
    if (op === "ask" && typeof b.text === "string" && b.text.trim()) {
      const work = await projects();
      const shop = await snapshot().catch(() => null);
      return {
        text: await personalAnswer("ask", {
          question: b.text.slice(0, 1500),
          today: brisbaneDate(),
          brief: shop ? jarvis("brief me", shop).message : null,
          projects: work,
        }),
      };
    }
    if (op === "subscribe" && validPush(b.subscription)) {
      state.devices = [
        ...devices().filter((s) => s.endpoint !== b.subscription.endpoint),
        b.subscription,
      ].slice(-8);
      persist();
      return { ok: true };
    }
    if (op === "unsubscribe") {
      state.devices = devices().filter((s) => s.endpoint !== b.endpoint);
      persist();
      return { ok: true };
    }
    if (
      !/^SM[a-f0-9]{32}$/i.test(b.id || "") &&
      !/^MM[a-f0-9]{32}$/i.test(b.id || "")
    )
      throw Error("Invalid message");
    const item = (await inbox()).find((m) => m.id === b.id);
    if (!item || item.from === myPhone || state.handled[b.id])
      throw Error("Stale message");
    if (op === "draft" && !item.blocked)
      return {
        text: await personalAnswer("draft", {
          clientMessage: item.body.slice(0, 1200),
          ownerDirections: String(b.text || "").slice(0, 1000),
        }),
      };
    if (op === "dismiss") {
      state.handled[b.id] = "dismissed";
      persist();
      return { ok: true };
    }
    if (
      op === "reply" &&
      !item.blocked &&
      b.confirmed === true &&
      typeof b.text === "string" &&
      b.text.trim() &&
      b.text.length <= 1000
    ) {
      if (state.handled[b.id]) throw Error("Already handled");
      state.handled[b.id] = "sending";
      persist();
      try {
        const sent = await (await provider()).sms(item.from, b.text.trim());
        state.handled[b.id] = sent.sid;
        persist();
        return { ok: true, status: sent.status };
      } catch {
        state.handled[b.id] = "check Twilio";
        persist();
        throw Error("Check Twilio before retrying");
      }
    }
    throw Error("Unsupported action");
  }
  let lastHelp=0;
  async function requestHelp() {
    if (!native || state.paused || Date.now()-lastHelp<300000) return;
    lastHelp=Date.now();
    await native.post("alert","A task is waiting for review. Open Jarvis on your Mac.");
  }
  return { handle, tick, requestHelp };
}
