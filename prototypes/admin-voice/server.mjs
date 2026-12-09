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
import { decode, brisbaneDate, validatePlan, minutes, voiceBooking } from "./model.mjs";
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
    !embedding &&
    !apiRequest
  )
    return json(res, 403, { error: "Cross-site access rejected." });
  try {
    if (req.method === "GET" && staticFiles[url.pathname]) {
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
    let uid;
    try { await database(); } catch { return json(res,503,{error:"The Mac helper could not connect to Firebase. Check its local credentials and try again."}); }
    try {
      uid = await adminConnection.verify(
        req.headers.authorization?.replace(/^Bearer /, ""),
      );
    } catch {
      return json(res, 401, {
        error: "Sign in to MexiCuts Admin with an authorized admin account.",
      });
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
        const wav = await localVoice.generate(b.text);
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
        event({ type: "progress", text: "Reading current bookings…" });
        const data = await snapshot();
        event({
          type: "progress",
          text: "Bookings loaded. Understanding your request…",
        });
        const plan = validatePlan(
          await interpret(b.message, history, data, controller.signal),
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
