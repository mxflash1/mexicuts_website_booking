import { weeklyReels } from "./personal/weekly-reels.mjs";
import { projectAnswer } from "./personal/projects.mjs";
import { personal, owner } from "./personal/service.mjs";
import { jarvis } from "./jarvis.mjs";
import http from "node:http";
import { connectAdmin } from "./auth.mjs";
import { createActionService } from "./actions.mjs";
import { createLocalVoice } from "./tts.mjs";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import {
  decode,
  brisbaneDate,
  validatePlan,
  minutes,
  voiceBooking,
} from "./model.mjs";
import { interpret } from "./helper.mjs";
const require = createRequire(import.meta.url),
  { GoogleAuth } = require("google-auth-library");
const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8796),
  origin = `http://localhost:${port}`,
  csrf = randomBytes(32).toString("hex");
const base =
  "https://firestore.googleapis.com/v1/projects/mexicuts-booking/databases/(default)/documents";
const localVoice = createLocalVoice();
const trustedParents = new Set([
  "https://mexicuts.au",
  "https://www.mexicuts.au",
  "https://mexicuts-booking.web.app",
  "https://mexicuts-booking.firebaseapp.com",
  origin,
]);
const remoteOrigin = "https://moliveracervantes-k6xvkl2.tail4df70c.ts.net:8443";
trustedParents.add(remoteOrigin);
const numberFile = path.join(
  os.homedir(),
  ".local/share/mexicuts-voice/owner-mobile",
);
const installed =
  root === path.join(os.homedir(), ".local/share/mexicuts-voice/app") &&
  port === 8796;
const phone = installed
  ? await readFile(numberFile, "utf8")
      .then((s) => s.trim())
      .catch(() => null)
  : null;
if (
  phone &&
  (!/^\+614\d{8}$/.test(phone) ||
    !owner({ admin: true, email: "0" + phone.slice(3) + "@mexicuts.local" }))
)
  throw Error("Unexpected Jarvis alert recipient");
const reelReply = weeklyReels();
const assistant = await personal({
  snapshot,
  phone,
  folder: installed
    ? undefined
    : path.join(os.tmpdir(), "jarvis-dev-" + process.pid),
});
if (installed)
  setInterval(
    () =>
      assistant
        .tick()
        .catch(() => console.warn("Jarvis notification check unavailable")),
    60000,
  ).unref();
let adminConnection, actionService;
let client;
let busy = false;
let databasePromise;
function database() {
  return (databasePromise ??= initializeDatabase().catch((e) => {
    databasePromise = null;
    throw e;
  }));
}
async function initializeDatabase() {
  if (client) return client;
  const folder = path.join(os.homedir(), ".config/firebase");
  const files = (
    process.env.GOOGLE_APPLICATION_CREDENTIALS ? [] : await readdir(folder)
  ).filter((n) => n.endsWith("_application_default_credentials.json"));
  const keyFile =
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    (files.length === 1 ? path.join(folder, files[0]) : null);
  if (!keyFile)
    throw Error(
      "Set GOOGLE_APPLICATION_CREDENTIALS to the Firebase credential file for this Mac.",
    );
  adminConnection = await connectAdmin(keyFile);
  actionService = createActionService({
    ...adminConnection,
    syncCash: async (bookingId, idToken) => {
      const endpoint = "https://updatepaymentstatus-tktzr4t4nq-uc.a.run.app";
      for (const methodOnly of [true, false]) {
        const r = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + idToken,
          },
          body: JSON.stringify({
            bookingId,
            paymentMethod: "cash",
            methodOnly,
            paymentDate: new Date().toLocaleDateString("en-AU", {
              timeZone: "Australia/Brisbane",
              day: "numeric",
              month: "long",
              year: "numeric",
            }),
          }),
          signal: AbortSignal.timeout(15000),
        });
        if (!r.ok) throw Error("Payment sheet sync failed.");
      }
    },
  });
  client = await new GoogleAuth({
    keyFile,
    scopes: ["https://www.googleapis.com/auth/datastore"],
  }).getClient();
  return client;
}
async function snapshot() {
  const c = await database();
  const start = brisbaneDate(new Date(Date.now() - 30 * 86400000));
  // Snapshot reads; confirmed changes use the authenticated action service.
  const [b, a] = await Promise.all([
    c.request({
      url: base + ":runQuery",
      method: "POST",
      timeout: 20000,
      data: {
        structuredQuery: {
          from: [{ collectionId: "bookings" }],
          where: {
            fieldFilter: {
              field: { fieldPath: "timeSlot" },
              op: "GREATER_THAN_OR_EQUAL",
              value: { stringValue: start },
            },
          },
          orderBy: [
            { field: { fieldPath: "timeSlot" }, direction: "ASCENDING" },
          ],
        },
      },
    }),
    c.request({ url: base + "/settings/availability", timeout: 20000 }),
  ]);
  const bookings = b.data
    .filter((x) => x.document)
    .map(({ document: d }) => {
      const v = decode({ mapValue: { fields: d.fields } });
      return voiceBooking(d.name.split("/").pop(), v);
    })
    .filter((b) =>
      /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2} (AM|PM)$/i.test(b.timeSlot),
    )
    .sort(
      (a, b) =>
        a.timeSlot.slice(0, 10).localeCompare(b.timeSlot.slice(0, 10)) ||
        minutes(a.timeSlot.slice(11)) - minutes(b.timeSlot.slice(11)),
    );
  return {
    bookings,
    availability: decode({ mapValue: { fields: a.data.fields } }),
    today: brisbaneDate(),
    loadedAt: new Date().toISOString(),
    mode: "live",
    since: start,
  };
}
function json(res, status, obj) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(obj));
}
async function body(req) {
  let s = "";
  for await (const c of req) {
    s += c;
    if (s.length > 20000) throw Error("Request too large.");
  }
  return JSON.parse(s);
}
const staticFiles = {
  "/jarvis/project-window.js": ["personal/project-window.js", "text/javascript"],
  "/jarvis/layouts.js": ["personal/layouts.js", "text/javascript"],
  "/jarvis/layouts.css": ["personal/layouts.css", "text/css"],
  "/jarvis/": ["personal/index.html", "text/html"],
  "/jarvis/main.js": ["personal/main.js", "text/javascript"],
  "/jarvis/main.css": ["personal/main.css", "text/css"],
  "/jarvis/app.webmanifest": [
    "personal/app.webmanifest",
    "application/manifest+json",
  ],
  "/jarvis/icon.png": ["personal/icon.png", "image/png"],
  "/jarvis/sw.js": ["personal/sw.js", "text/javascript"],
  "/": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/style.css": ["style.css", "text/css"],
  "/orb.js": ["orb.js", "text/javascript"],
};
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  const url = new URL(req.url, origin);
  let referrerOrigin;
  try {
    referrerOrigin = new URL(req.headers.referer).origin;
  } catch {}
  const embedding =
    req.method === "GET" &&
    url.pathname === "/" &&
    url.searchParams.get("embed") === "1" &&
    trustedParents.has(url.searchParams.get("parent")) &&
    (!referrerOrigin || trustedParents.has(referrerOrigin));
  if (!embedding) res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors ${embedding ? [...trustedParents].join(" ") : "'none'"}; base-uri 'none'; form-action 'self'`,
  );
  if (url.pathname.startsWith("/jarvis/")) {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' https://www.gstatic.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://mexicuts.au; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
  }
  if (
    ![
      `localhost:${port}`,
      `127.0.0.1:${port}`,
      new URL(remoteOrigin).host,
    ].includes(req.headers.host)
  )
    return json(res, 403, { error: "Local access only." });
  const requestOrigin = req.headers.origin;
  const apiRequest = url.pathname.startsWith("/api/");
  const originAllowed =
    !requestOrigin ||
    trustedParents.has(requestOrigin) ||
    requestOrigin === remoteOrigin ||
    requestOrigin === `http://${req.headers.host}`;
  if (!originAllowed) return json(res, 403, { error: "Origin rejected." });
  if (requestOrigin && apiRequest) {
    res.setHeader("Access-Control-Allow-Origin", requestOrigin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type, X-Voice-Token",
    );
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
  if (req.method === "OPTIONS" && apiRequest) {
    res.writeHead(204);
    return res.end();
  }
  if (
    req.headers["sec-fetch-site"] === "cross-site" &&
    url.pathname !== "/jarvis/" &&
    !embedding &&
    !apiRequest
  )
    return json(res, 403, { error: "Cross-site access rejected." });
  try {
    if (req.method === "GET" && url.pathname === "/jarvis/config.json") {
      const config = await (
        await fetch("https://mexicuts.au/__/firebase/init.json", {
          signal: AbortSignal.timeout(9000),
        })
      ).json();
      if (config.projectId !== "mexicuts-booking")
        throw Error("Unexpected project");
      return json(res, 200, {
        apiKey: config.apiKey,
        appId: config.appId,
        projectId: config.projectId,
      });
    }
    if (req.method === "GET" && Object.hasOwn(staticFiles, url.pathname)) {
      const [file, type] = staticFiles[url.pathname];
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
      return res.end(await readFile(path.join(root, file)));
    }
    if (req.method === "GET" && url.pathname === "/api/session")
      return json(res, 200, {
        csrf,
        mode: "live",
        voice: localVoice.status(),
      });
    if (req.headers["x-voice-token"] !== csrf)
      return json(res, 403, {
        error: "Refresh the page to start a local session.",
      });
    let uid, identity;
    try {
      await database();
    } catch {
      return json(res, 503, {
        error:
          "The Mac helper could not connect to Firebase. Check its local credentials and try again.",
      });
    }
    try {
      identity = await adminConnection.verify(
        req.headers.authorization?.replace(/^Bearer /, ""),
        true,
      );
      uid = identity.uid;
    } catch {
      return json(res, 401, {
        error: "Sign in to MexiCuts Admin with an authorized admin account.",
      });
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/personal/")) {
      if (!owner(identity))
        return json(res, 403, { error: "Use your MexiCuts owner login." });
      const op = url.pathname.slice("/api/personal/".length);
      try {
        const input = await body(req);
        if (op === "ask" && typeof input.text === "string" && input.text.length <= 1500) {
          const plan = await projectAnswer(input.text, input.project);
          if (plan) return json(res, 200, { text: plan.message, projects: plan.projects });
        }
        return json(res, 200, await assistant.handle(op, input, identity));
      } catch {
        return json(res, 409, {
          error:
            op === "reply"
              ? "Could not verify the send. Refresh and check Twilio before retrying."
              : "Could not complete that request. Refresh and try again.",
        });
      }
    }
    if (req.method === "POST" && url.pathname === "/api/apply") {
      const b = await body(req);
      if (b.confirmed !== true)
        return json(res, 400, {
          error: "Confirm the exact change before saving.",
        });
      try {
        return json(
          res,
          200,
          await actionService.apply(
            b.actionId,
            uid,
            req.headers.authorization?.replace(/^Bearer /, ""),
          ),
        );
      } catch (e) {
        return json(res, 409, { error: e.message });
      }
    }
    if (req.method === "POST" && url.pathname === "/api/speech") {
      const b = await body(req);
      if (typeof b.text !== "string" || !b.text.trim() || b.text.length > 2500)
        return json(res, 400, {
          error: "Speech text must be 1 to 2500 characters.",
        });
      try {
        const wav = await localVoice.generate(b.text, b.personal === true && owner(identity));
        if (!res.destroyed) {
          res.writeHead(200, {
            "Content-Type": "audio/wav",
            "Cache-Control": "no-store",
          });
          res.end(wav);
        }
      } catch (e) {
        if (!res.destroyed) json(res, 503, { error: e.message });
      }
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/bookings")
      return json(res, 200, await snapshot());
    if (req.method === "POST" && url.pathname === "/api/chat") {
      if (busy)
        return json(res, 409, {
          error: "The helper is already answering. Please wait.",
        });
      const b = await body(req);
      if (
        typeof b.message !== "string" ||
        !b.message.trim() ||
        b.message.length > 2000
      )
        throw Error("Enter a message of up to 2,000 characters.");
      const history = Array.isArray(b.history)
        ? b.history
            .slice(-12)
            .filter(
              (x) =>
                ["user", "assistant"].includes(x.role) &&
                typeof x.text === "string",
            )
            .map((x) => ({ role: x.role, text: x.text.slice(0, 2500) }))
        : [];
      busy = true;
      const controller = new AbortController();
      res.on("close", () => controller.abort());
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store",
      });
      const event = (x) => {
        if (!res.destroyed) res.write(JSON.stringify(x) + "\n");
      };
      try {
        if (b.personal === true && owner(identity)) {
          if (installed) {
            // The embedded voice client appends action metadata to its history.
            const last = history.at(-1);
            const recent = last?.role === "assistant"
              ? [{ ...last, text: last.text.replace(/ \{"kind":"answer",.*\}$/, "") }]
              : [];
            const response = await reelReply(uid, b.message, recent);
            if (response) {
              event({
                type: "result",
                plan: { kind: "answer", message: response, bookingIds: [] },
              });
              return;
            }
          }
          const plan = await projectAnswer(b.message, b.project);
          if (plan) {
            event({ type: "result", plan: { ...plan, bookings: [] } });
            return;
          }
        }
        event({ type: "progress", text: "Reading current bookings…" });
        const data = await snapshot();
        event({
          type: "progress",
          text: "Bookings loaded. Understanding your request…",
        });
        const projectQuestion =
          owner(identity) &&
          /\b(projects?|opportunities|what should i focus on|where am i at|what am i working on)\b/i.test(
            b.message,
          );
        const shortcut = projectQuestion ? null : jarvis(b.message, data);
        if (
          installed &&
          b.personal === true &&
          owner(identity) &&
          shortcut?.kind === "answer" &&
          /brief/i.test(b.message)
        )
          shortcut.message = await reelReply(uid, b.message, history, shortcut.message);
        const plan = validatePlan(
          projectQuestion
            ? {
                kind: "answer",
                bookingIds: [],
                message: (
                  await assistant.handle("ask", { text: b.message }, identity)
                ).text,
              }
            : (shortcut ??
                (await interpret(b.message, history, data, controller.signal))),
          data,
        );
        event({
          type: "progress",
          text: ["cash", "accept", "create"].includes(plan.kind)
            ? "Change checked against live booking data."
            : "Answer ready.",
        });
        event({ type: "result", plan: actionService.propose(plan, uid) });
      } catch (e) {
        event({ type: "error", error: e.message });
      } finally {
        busy = false;
        res.end();
      }
      return;
    }
    json(res, 404, { error: "Not found." });
  } catch (e) {
    json(res, 500, {
      error: e.message.includes("credential")
        ? e.message
        : "Unable to load live data. Check the local Firebase login and connection, then retry.",
    });
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log(`MexiCuts Voice: ${origin} (authenticated live actions)`),
);

for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    localVoice.close();
    server.close();
    process.exit(0);
  });
