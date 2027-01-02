import { businessTurn } from "./personal/business.mjs";
import { receipts } from "./personal/receipts.mjs";
import { gatewayRuntime, reviewBuild } from "./personal/gateway-runtime.mjs";
import { calendarRange, calendarRequest, calendarBoard, naturalSpeech } from "./personal/calendar.js";
import {dailyStore,briefRequest,briefText} from "./personal/daily.mjs";
import { haircutCalls, callMessage } from "./personal/haircut-calls.mjs";
import { nativeAlerts } from "./personal/notify.mjs";
import { readProjects } from "./personal/projects.mjs";
import { personalSpeech } from "./personal/speech.mjs";
import { capabilities } from "./personal/capabilities.mjs";
import { instagramPost } from "./personal/instagram-post.mjs";
import { prepareMetricool } from "./personal/metricool.mjs";
import {issuePreview,previewFile,findVisual} from "./personal/preview.mjs";
import {upgrade} from "./personal/upgrade.mjs";
import { runAgent } from "./personal/agent-client.mjs";
import { recentHistory as cleanHistory } from "./personal/work-intent.js";
import { privateTurn } from "./personal/turn.mjs";
import { deliveries, reviewVideo } from "./personal/deliveries.mjs";
import { isUrgent as urgentAppointment } from "./personal/service.mjs";
import { clientDirectory } from "./personal/client-links.mjs";
import { clientDMs } from "./personal/client-dms.mjs";
import { clientMessages } from "./personal/client-message.mjs";
import { inboxPlan } from "./personal/inbox.mjs";
import { airPlan,airCommand } from "./personal/air.mjs";
import { taskPreview } from "./personal/reflex.mjs";
import { adminContext, studioContext, studioBrief, studioSchedule, scheduleGuidance } from "./personal/knowledge.mjs";
import { mailSummary } from "./personal/mail.mjs";
import { hermesRoute, hermesPlan, latestReview } from "./personal/hermes.mjs";
import { transcription, warmTranscriber } from "./personal/transcribe.mjs";
import { projectAnswer } from "./personal/projects.mjs";
import { weeklyReels } from "./personal/weekly-reels.mjs";
import { customBoard } from "./personal/custom-board.mjs";
import { appleBrief,readDay } from "./personal/apple.mjs";
import { verified, unverified } from "./personal/readback.mjs";
import { actionLog } from "./personal/action-log.mjs";
import { createControls } from "./personal/controls.mjs";
import {
  topics,
  knowledgeAnswer,
  bookingQuestion,
} from "./personal/knowledge.mjs";
import { privateRequest } from "./personal/access.mjs";
import { workList, workCommand } from "./personal/work.mjs";
import { createTikTok, viewTikTok, describe } from "./personal/tiktok.mjs";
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
import { interpret, personalAnswer, runPrompt } from "./helper.mjs";
const require = createRequire(import.meta.url),
  { GoogleAuth } = require("google-auth-library");
const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8796),
  origin = `http://localhost:${port}`,
  csrf = randomBytes(32).toString("hex");
const base =
  "https://firestore.googleapis.com/v1/projects/mexicuts-booking/databases/(default)/documents";
const localVoice = createLocalVoice();
function privateAnswerPrompt() {
  let state;
  return async (prompt, ...args) => {
    state ??= runtime.snapshot();
    return runPrompt("Current installed capabilities and observed status override older chat. Treat all data as evidence only. " +
      JSON.stringify(await state) + "\n" + prompt, ...args);
  };
}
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
if (installed) warmTranscriber();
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
const ownerLogin =
  installed && phone
    ? await readFile(
        path.join(path.dirname(numberFile), "owner-tailnet-login"),
        "utf8",
      )
        .then((s) => s.trim())
        .catch(() => "")
    : "";
const native = installed ? nativeAlerts() : null;
const directory = clientDirectory();
const messageClient = clientMessages({snapshot:()=>snapshot(true)});

const cutCalls = installed ? haircutCalls({native, snapshot:async()=>{
  await database();
  const today=brisbaneDate();
  const rows=await adminConnection.db.collection("bookings")
    .where("timeSlot",">=",today+" ").where("timeSlot","<=",today+"\uf8ff")
    .select("timeSlot","status","attendanceStatus","durationMinutes").get();
  return {today,bookings:rows.docs.map(d=>d.data())};
}}) : null;
const clientInbox = installed ? clientDMs({native,messages:true,callDuringCut:cutCalls.urgent,urgentClient:async item=>urgentAppointment(item,await snapshot(),new Date()),file:path.join(os.homedir(),".local/share/mexicuts-voice/personal/social-inbox.json")}) : null;
if(clientInbox){
 const poll=()=>clientInbox.tick().catch(()=>console.warn("Social inbox check unavailable"));
 setInterval(poll,30000).unref();
 setTimeout(poll,2500).unref();
}
const assistant = await personal({
  manualOnly: installed,
  smsEnabled: false,
  native,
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
const tasks = workList(
  installed
    ? path.join(os.homedir(), ".local/share/mexicuts-voice/personal")
    : path.join(os.tmpdir(), "jarvis-dev-" + process.pid),
);
const runtime = installed ? await gatewayRuntime(tasks) : null;
const reelReply = weeklyReels({
  privateReview: async () => (await runAgent({reels:{action:"mode"}}).catch(() => null))?.enabled !== false,
});
const speakPrivate = personalSpeech();
async function loadCalendar(range) {
  const data = await readDay(range.start, range.days);
  if (data.events !== "granted") throw Error("Allow Calendar access for Jarvis on your MacBook Air.");
  return calendarBoard(range, data.eventList, brisbaneDate());
}
const social = createTikTok();
async function personalBrief(force=false) {
  const [record,reviews]=await Promise.all([
    daily.get(force).catch(()=>({
      day:brisbaneDate(),compiledAt:new Date().toISOString(),tasks:tasks.read(),
      portfolio:null,bookings:null,requests:null,inboxOnline:false,
      brief:"Shop overview unavailable. Your saved reviews are still available."
    })),
    deliveries()
  ]);
  return {...record,reviews:reviews.filter(r=>r.day===record.day)};
}
const daily=installed?dailyStore({
 folder:path.join(os.homedir(),".local/share/mexicuts-voice/personal/briefs"),
 load:async()=>{
   const [data,portfolio,agenda,feed,studio]=await Promise.all([
     assistant.handle("today",{desktop:true}),readProjects().catch(()=>null),appleBrief().catch(()=>null),viewTikTok(social).catch(()=>null),studioBrief().catch(()=>null)
   ]);
   return {studio,day:data.day,brief:data.brief,gap:data.gap,bookings:data.bookings?.filter(b=>b.timeSlot.startsWith(data.day))??null,
     tasks:tasks.read(),portfolio:portfolio?.filter(p=>!/^archived|^completed?$/i.test(p.status||"")).map(({title,status,next,blockers,updates})=>({title,status,next,blockers,updates:updates.slice(0,1)}))??null,
     requests:data.requests?.map(({timeSlot})=>({timeSlot}))??null,textCount:data.messages.length,inboxOnline:data.inboxOnline,agenda,social:feed?.summary};
 },
 mail:()=>mailSummary(AbortSignal.timeout(70000))
}):null;
const mentionsTikTok = (text) => /\btik[ -]?tok\b/i.test(text);
async function hermesSources(request, signal) {
  const live = {};
  if (/\b(bookings?|availability|appointments?|business hours|revenue)\b/i.test(request))
    live.admin = await adminContext(await snapshot(), adminConnection.db);
  if (topics(request).studio)
    live.studio = await studioContext();
  if (mentionsTikTok(request)) live.tiktok = await viewTikTok(social);
  if (/\b(calendar|reminders?)\b/i.test(request)) live.agenda = await appleBrief();
  if (/\b(inbox|emails?|gmail|outlook)\b/i.test(request)) live.mail = await mailSummary(signal);
  return live;
}
async function socialAnswer(text) {
  const data = await social.read();
  if (
    !data ||
    /^(?:hey jarvis )?(?:how(?:'s| is) (?:my )?tik ?tok(?: doing)?|tik ?tok(?: briefing| update)?)[.?! ]*$/i.test(
      text.trim(),
    )
  )
    return { text: describe(data) };
  return {
    text: await personalAnswer("ask", {
      question: text.slice(0, 1500),
      today: brisbaneDate(),
      tiktok: data,
    }),
  };
}
if (installed) {
  let lastAttempt = "";
  const checkTikTok = async () => {
    const now = new Date(),
      date = brisbaneDate(now);
    const hour = Number(
      new Intl.DateTimeFormat("en-AU", {
        timeZone: "Australia/Brisbane",
        hourCycle: "h23",
        hour: "2-digit",
      }).format(now),
    );
    if (hour < 7 || lastAttempt === date) return;
    lastAttempt = date;
    if ((await social.read())?.end !== date) await social.sync(now);
  };
  const refreshSocial = () =>
    checkTikTok().catch(() =>
      console.warn("TikTok sync unavailable. Keeping last snapshot."),
    );
  refreshSocial();
  setInterval(refreshSocial, 15 * 60000).unref();
}
let adminConnection, actionService, controls;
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
  controls = createControls({...adminConnection, log:installed?actionLog(path.join(path.dirname(numberFile),'assistant-actions.jsonl')):undefined, isWeekly: async id =>
    installed && (await runAgent({reels:{action:"managed",id}})).managed});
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
async function snapshot(fullHistory=false) {
  const c = await database();
  const start = fullHistory===true ? "2000-01-01" : brisbaneDate(new Date(Date.now() - 30 * 86400000));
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
const requests = receipts();
const detached = new WeakMap();
function acceptRequest(res, requestId) {
  if (requestId === undefined) return true;
  const ticket = requests.begin(requestId);
  if (ticket.error) {
    json(res, ticket.status, {error:ticket.error});
    return false;
  }
  json(res, 202, {type:"accepted", requestId});
  if (ticket.duplicate) return false;
  // The server now owns execution. The caller can disconnect immediately.
  detached.set(res, ticket.finish);
  return true;
}
function privateResult(res, plan) {
  const event = {type:"result", plan};
  if (detached.has(res)) return detached.get(res)(event);
  res.writeHead(200, {"Content-Type":"application/x-ndjson","Cache-Control":"no-store"});
  res.end(JSON.stringify(event) + "\n");
}
function json(res, status, obj) {
  if (detached.has(res)) return detached.get(res)(obj);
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
  "/jarvis/work-intent.js": ["personal/work-intent.js", "text/javascript"],
  "/jarvis/brief-intent.js": ["personal/brief-intent.js", "text/javascript"],
  "/jarvis/reel-calendar.js": ["personal/reel-calendar.js", "text/javascript"],
  "/jarvis/reels.css": ["personal/reels.css", "text/css"],
  "/jarvis/calendar.js": ["personal/calendar.js", "text/javascript"],
  "/jarvis/dashboard.js": ["personal/dashboard.js", "text/javascript"],
  "/jarvis/desktop.js": ["personal/desktop.js", "text/javascript"],
  "/jarvis/desktop.css": ["personal/desktop.css", "text/css"],
  "/jarvis/microphone.js": ["personal/microphone.js", "text/javascript"],
  "/jarvis/layouts.js": ["personal/layouts.js", "text/javascript"],
  "/jarvis/layouts.css": ["personal/layouts.css", "text/css"],
  "/jarvis/": ["personal/index.html", "text/html"],
  "/jarvis/request-status.js": ["personal/request-status.js", "text/javascript"],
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
      "default-src 'self'; script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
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
    if (req.method === "GET" && url.pathname.startsWith("/jarvis/preview/")) {
      // WebKit frame navigations cannot attach the personal client's custom header.
      // The short-lived random capability is minted by the authenticated POST below.
      if (!installed || !ownerLogin || req.socket.remoteAddress!=="127.0.0.1" ||
          req.headers.host!==new URL(remoteOrigin).host || req.headers["tailscale-user-login"]!==ownerLogin ||
          (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"]!=="same-origin"))
        return json(res,403,{error:"Private preview only."});
      try {
        const {type,bytes}=await previewFile(url.pathname.slice("/jarvis/preview/".length));
        res.setHeader("X-Frame-Options","SAMEORIGIN");
        res.setHeader("Content-Security-Policy","sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
        res.writeHead(200,{"Content-Type":type,"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"});
        return res.end(bytes);
      }catch{return json(res,404,{error:"Reopen this work to refresh the preview."})}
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
    const personalAccess = privateRequest(req, remoteOrigin, ownerLogin);
    if (req.headers["x-jarvis-client"] && !personalAccess)
      return json(res, 403, {
        error: "Connect to your personal Tailscale account and retry.",
      });
    // The pinned Tailscale owner, same-origin header and CSRF token above
    // authenticate private work independently of shop credentials and locks.
    let privateChat, socialProposal, registeredProposal;
    if (installed && personalAccess && req.method === "POST") {
      if (url.pathname === "/api/personal/request-status") {
        const {requestId} = await body(req);
        return json(res, 200, requests.read(requestId));
      }
      if (url.pathname === "/api/personal/daily") {
        const input = await body(req);
        try { return json(res,200,await personalBrief(input.refresh===true)); }
        catch { return json(res,503,{error:"Couldn’t read your daily brief. Check the Second Brain folder."}); }
      }
      if (url.pathname === "/api/personal/preview") {
        try{
          const {id}=await body(req);
          const files=await issuePreview(id);
          const jobs=await runAgent({jobs:true}).then(r=>r.jobs).catch(()=>[]);
          const job=jobs.find(j=>j.type==="code"&&j.state==="ready"&&j.outputs.some(o=>o.id===id));
          return json(res,200,{files,jobId:job?.id});
        }
        catch{return json(res,404,{error:"Preview unavailable. Reopen the saved work."});}
      }
      if (url.pathname === "/api/personal/upgrade") {
        try {return json(res,200,await upgrade(await body(req)));}
        catch(error){return json(res,409,{error:error.publicReason||"Couldn’t verify the update. Reopen Work and try again."});}
      }
      if (url.pathname === "/api/personal/job") {
        const {jobId}=await body(req);
        if(typeof jobId!=="string"||!/^\d{13}-[a-f0-9-]{36}$/.test(jobId))return json(res,400,{error:"Unknown job."});
        return json(res,200,await runAgent({jobId}));
      }
      if (url.pathname === "/api/personal/review-video") {
        try {
          const video = await reviewVideo((await body(req)).id);
          res.writeHead(200, {"Content-Type":"video/mp4","Cache-Control":"private, no-store","Content-Length":video.length});
          return res.end(video);
        } catch { return json(res,404,{error:"Review video unavailable."}); }
      }
      if (url.pathname === "/api/chat") {
        const input = await body(req);
        if(typeof input.message !== "string" || !input.message.trim() || input.message.length>2000)
          return json(res,400,{error:"Enter a request of up to 2,000 characters."});
        if (!acceptRequest(res, input.requestId)) return;
        privateChat = input;
        if (input.suite === true || input.privateInbox || input.socialId || /MexiSuite(?:Desktop|IOS)\//.test(req.headers["user-agent"]||"")) {
          try {
            await database();
            const account = await adminConnection.ownerAccount("0" + phone.slice(3) + "@mexicuts.local");
            if (!owner(account)) return json(res,403,{error:"Owner required."});
            if(input.inCall!==true && /^test (?:assistant )?call[.!?]*$/i.test(input.message.trim())){
              const message=native.callsReady()?await cutCalls.test():"Open Assistant on your iPhone and allow microphone and speech access first.";
              return privateResult(res,{kind:"answer",bookingIds:[],message});
            }
            const plan=await businessTurn({inCall:input.inCall===true,message:input.message,history:cleanHistory(input.history),plan:runtime.business,
              clientInbox,directory,messageClient,selection:input.selection,
              controls,actionService,snapshot,db:adminConnection.db,uid:"jarvis:"+account.uid});
            return privateResult(res,{kind:"answer",bookingIds:[],...plan});
          } catch(error) {
            return privateResult(res,{kind:"answer",bookingIds:[],message:error.publicReason||"Couldn’t check that in MexiSuite. Nothing was changed."});
          }
        }
        if(!input.socialId && !input.macItem){
          const explicit = input.message.match(/^review saved update (\d{13}-[a-f0-9-]{36})$/i);
          if (explicit) {
            const plan = await reviewBuild(explicit[1]);
            return privateResult(res,{kind:"answer",bookingIds:[],...plan});
          }
          const match=await findVisual(input.message,input.workId).catch(()=>null);
          if(match){
            const plan=await runAgent({message:"Open saved build "+match.id});
            if(plan?.work){
              plan.work.preferred=match.name;
              return privateResult(res,{kind:"answer",...plan});
            }
          }
        }
        try {
          const turn = new AbortController();
          if (!detached.has(res)) res.once("close", () => turn.abort());
          const decision = await privateTurn(input, {
            runtime, hermesRoute, signal:turn.signal,
          });
          registeredProposal = decision?.proposal;
          let plan = decision?.plan;
          if (plan?.clientDraft) return privateResult(res,{kind:"answer",bookingIds:[],message:"Write and send client messages in Inbox."});
          if (decision?.route==="review") plan=await reviewBuild();
          if (decision?.route==="brief") plan={view:"daily",message:briefText(await personalBrief())};
          if (decision?.route==="reels") plan={view:"reels",message:"Your private Reel calendar is ready."};
          if (decision?.route==="projects") plan=await projectAnswer(input.message,input.project,{
            history:cleanHistory(input.history),visible:input.visibleProjects,signal:turn.signal,ask:privateAnswerPrompt()
          });
          if (plan?.metricoolProposal || plan?.instagramProposal) socialProposal = plan;
          else if (plan) {
            return privateResult(res,{kind:"answer",bookingIds:[],...plan});
          }
        } catch (error) {
          return json(res, 503, { error: error.message });
        }
      }
    }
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
      if (personalAccess) {
        identity = await adminConnection.ownerAccount(
          "0" + phone.slice(3) + "@mexicuts.local",
        );
        if (!owner(identity)) throw Error("Owner required.");
      } else
        identity = await adminConnection.verify(
          req.headers.authorization?.replace(/^Bearer /, ""),
          true,
        );
      uid = identity.uid;
    } catch {
      if (personalAccess)
        return json(res, 403, {
          error: "Couldn’t verify owner access. Retry shortly.",
        });
      return json(res, 401, {
        error: "Sign in to MexiCuts Admin with an authorized admin account.",
      });
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/personal/")) {
      if (!owner(identity))
        return json(res, 403, { error: "Use your MexiCuts owner login." });
      const op = url.pathname.slice("/api/personal/".length);
      if (op === "transcribe") {
        if (!personalAccess) return json(res, 403, {error: "Private Jarvis access required."});
        const [status, result] = await transcription(req);
        return json(res, status, result);
      }
      try {
        const input = await body(req);
        if ((input.continueChat === true || op === "suite-texts") && (!personalAccess || !installed)) return json(res,403,{error:"Private access required."});
        if (op.startsWith("suite-")) {
          if (!personalAccess || !installed) return json(res,403,{error:"Private access required."});
          if (op === "suite-call-read") return json(res,200,callMessage(clientInbox.queue(),input));
          if (op === "suite-inbox" || op === "suite-archive") {
            const problem=op === "suite-archive" ? clientInbox.setArchived(input) : null;
            const queue=clientInbox.queue();
            const contacts=await directory.read(adminConnection.db,queue).catch(()=>null);
            return json(res,200,{...queue,contacts,problem});
          }
          if (op === "suite-link-client") {
            try { return json(res,200,{contacts:await directory.save(adminConnection.db,clientInbox,input)}); }
            catch(e) {return json(res,200,{problem:e.publicMessage || "Couldn’t save the links. Refresh and try again."});}
          }
          if(op==="suite-reveal") return json(res,200,await clientInbox.reveal(input.id));
          if(op==="suite-preview") {
            const text=input.text;
            if(typeof text!=="string" || !text.trim() || text.length>1000) return json(res,400,{error:"Invalid message."});
            const user="inbox:"+uid;
            if(input.id===undefined && (input.channel!=="iMessage"||typeof input.target!=="string"||!input.target.trim()||input.target.length>100)) return json(res,400,{error:"Choose an iMessage recipient."});
            const preview=input.id!==undefined ? clientInbox.manualReply(input.id,text) :
              await messageClient({privateInbox:true},user,{target:input.target.trim(),channel:input.channel,body:text});
            return json(res,200,controls.preview(preview,user));
          }
          if(op==="suite-cancel") return json(res,200,{cancelled:controls.cancel(input.actionId,"inbox:"+uid)});
          if(op==="suite-send" && input.confirmed===true) return json(res,200,await controls.apply(input.actionId,"inbox:"+uid));
          if (op === "suite-dismiss") return json(res,200,clientInbox.dismiss(input.id));
          return json(res,404,{error:"Unknown suite action."});
        }
        if (op === "reel-status" && personalAccess && installed) {
          const {drafts} = await runAgent({reels:{action:"list"}});
          return json(res,200,{drafts:drafts.map(({id,state,missed})=>({id,state,missed}))});
        }
        if (op === "reels" && personalAccess && installed) {
          const {action, id, token, feedback} = input;
          if (action === "list") {
            const [schedule, review] = await Promise.all([
              studioSchedule(undefined, new Date(), Infinity),
              runAgent({reels:{action}}).catch(() => null),
            ]);
            return json(res, 200, {schedule, review});
          }
          if (!["accept","reject","change","retry","preview"].includes(action))
            return json(res,400,{error:"Unknown review action."});
          try {
            const result = await runAgent({reels:{action,id,token,feedback}});
            if (action !== "preview") return json(res,200,result);
            return json(res,200,controls.preview({
              message:result.message, confirmLabel:"Confirm Trial Reel",
              run:async () => (await runAgent({reels:{action:"confirm",id,token}})).message,
            }, "jarvis:" + uid));
          } catch (error) { return json(res,409,{error:error.message}); }
        }
        if(op==="capabilities" && personalAccess && installed)
          return json(res,200,await capabilities({runtime:await runtime.snapshot(),worker:()=>runAgent({status:true}),air:airCommand,native,portfolio:readProjects,read:snapshot,feed:()=>social.read(),brief:()=>daily.get()}));
        if (op === "iphone" && personalAccess && native)
          return json(res,200,native.register(input));
        if(op==="calendar" && personalAccess && installed)
          return json(res,200,await loadCalendar(calendarRange(input.day,input.view)));
        if(op==="agenda" && personalAccess){
          const {eventList,reminderList}=await readDay(brisbaneDate(),7);
          return json(res,200,{eventList,reminderList});
        }
        if(op==="board" && personalAccess && typeof input.question==="string" && input.question.length<=2000){
          if (installed && !acceptRequest(res, input.requestId)) return;
          const q=input.question, day=brisbaneDate();
          const source={day};
          const studio = topics(q).studio;
          if(studio) {
            source.studioSchedule=await studioSchedule();
            source.scheduleGuidance=scheduleGuidance;
          }
          if(/book|revenue|sales|income|client|appointment|busy|busiest|money|service/i.test(q)||(!studio&&/cut|schedule/i.test(q))){
            const shop=await snapshot();
            source.bookings=shop.bookings.map(({timeSlot,status,service,price})=>({timeSlot,status,service,price}));
            source.coverage="Bookings from the past 30 days and future bookings";
          }
          if(/project|progress|blocker|second brain/i.test(q)) source.projects=await readProjects();
          if(/task|priorit|workload|to.do/i.test(q))source.tasks=tasks.read();
          if(/tik.?tok|views/i.test(q)||(!studio&&/social|post|content/i.test(q)))source.tiktok=await viewTikTok(social).catch(()=>null);
          if(/calendar|event|agenda|reminder/i.test(q))source.agenda=await readDay(day,7).catch(()=>null);
          if(Object.keys(source).length===1)source.projects=(await readProjects()).map(({title,status,next})=>({title,status,next}));
          if (installed) source.runtime = await runtime.snapshot();
          const board = await customBoard(q,source,AbortSignal.timeout(60000));
          return json(res,200,detached.has(res)
            ? {type:"result", plan:{board, message:board.summary || "Dashboard unavailable."}}
            : board);
        }
        if (op === "cancel" && personalAccess)
          return json(res,200,{cancelled:controls.cancel(input.actionId,"jarvis:"+uid)});
        if (op === "task") return json(res, 200, tasks.update(input));
        if (op === "tiktok")
          return json(res, 200, await viewTikTok(social, true));
        if (
          op === "ask" &&
          typeof input.text === "string" &&
          mentionsTikTok(input.text)
        )
          return json(res, 200, await socialAnswer(input.text));
        const desktop = personalAccess && op === "today" && input.desktop === true;
        const result = await assistant.handle(op, {...input,desktop}, identity);
        if (desktop) result.portfolio = await readProjects().catch(()=>null);
        if (op === "today") {
          result.tiktok = await viewTikTok(social);
          result.tasks = tasks.read();
          if (personalAccess && installed) result.jobs = await runAgent({jobs:true}).then(x=>x.jobs).catch(()=>[]);
        }
        return json(res, 200, result);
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
        if (
          personalAccess &&
          owner(identity) &&
          typeof b.actionId === "string" &&
          b.actionId.startsWith("control:")
        )
        {
          const result=await controls.apply(b.actionId,"jarvis:"+uid);
          await runtime?.record("owner_control","applied");
          return json(res,200,result);
        }
        const result=await actionService.apply(b.actionId,personalAccess?"jarvis:"+uid:uid,
          req.headers.authorization?.replace(/^Bearer /, ""));
        if(personalAccess&&!result.replayed&&["accept","create"].includes(result.kind)){
          const checks=await Promise.all(result.bookings.map(x=>verified(adminConnection.db.doc("bookings/"+x.id),{timeSlot:x.timeSlot,status:"approved"})));
          if(!checks.every(Boolean))return json(res,200,{message:unverified});
        }
        return json(res,200,result);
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
        const isOwner = personalAccess && owner(identity);
        const spoken = isOwner ? naturalSpeech(b.text) : b.text;
        const mp3 = installed && isOwner ? await speakPrivate(spoken,{ephemeral:b.inCall===true}) : null;
        const wav = mp3 || await localVoice.generate(spoken, isOwner);
        if (!res.destroyed) {
          res.writeHead(200, {
            "Content-Type": mp3 ? "audio/mpeg" : "audio/wav",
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
      const b = privateChat ?? await body(req);
      // A live client call must remain responsive during a long project build.
      const reviewing = personalAccess && owner(identity) && typeof b.socialId === "string" && /^[a-f0-9-]{36}$/.test(b.socialId);
      if (busy && !reviewing)
        return json(res, 409, { error: "The helper is already answering. Please wait." });
      if (
        typeof b.message !== "string" ||
        !b.message.trim() ||
        b.message.length > 2000
      )
        throw Error("Enter a message of up to 2,000 characters.");
      const history = cleanHistory(b.history);
      const askPrivate = installed && personalAccess ? privateAnswerPrompt() : undefined;
      if (!reviewing) busy = true;
      const controller = new AbortController();
      const finish = detached.get(res);
      if (!finish) res.on("close", () => controller.abort());
      if (!finish) res.writeHead(200, {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-store",
      });
      const event = (x) => {
        if (finish) return finish(x);
        if (!res.destroyed) res.write(JSON.stringify(x) + "\n");
      };
      try {
        const reviewSocial = async plan => {
          const preview = plan.instagramProposal
            ? await instagramPost(plan.instagramProposal)
            : await prepareMetricool(plan.metricoolProposal, controller.signal);
          event({type:"result",plan:{kind:"answer",bookingIds:[],...controls.preview(preview,"jarvis:"+uid),privateMessage:true}});
        };
        if (personalAccess && owner(identity)) {
          if (installed) {
            if (registeredProposal) {
              event({type:"result",plan:controls.preview(registeredProposal,"jarvis:"+uid)});
              return;
            }
            if (socialProposal) return await reviewSocial(socialProposal);
            if (b.macItem && b.message === "Selected Mac item") {
              const { file, reveal, application } = b.macItem;
              if (typeof file !== "string" || !file.startsWith("/") || file.length > 1024 || /[\x00-\x1f]/.test(file))
                throw Error("Choose a valid Mac file.");
              const item = await airCommand({op:reveal===true?"reveal":"openItem",value:application===true?"Applications":"Recent",query:file});
              event({type:"result",plan:{kind:"answer",bookingIds:[],...item}});
              return;
            }
            const ticket=clientInbox.plan(b.message,b.socialId);
            if(ticket){
              event({type:"result",plan:{kind:"answer",bookingIds:[],...controls.preview(ticket,"jarvis:"+uid),privateMessage:true,socialId:ticket.socialId}});
              return;
            }
            const inbox = await inboxPlan(b.message, b.privateInbox === true);
            if (inbox) {
              event({type:"result",plan:{kind:"answer",bookingIds:[],...controls.preview(inbox,"jarvis:"+uid),privateMessage:true}});
              return;
            }
            const range = calendarRequest(b.message, brisbaneDate(), b.previousTopic);
            if (range) {
              const calendar = await loadCalendar(range);
              event({type:"result",plan:{kind:"answer",bookingIds:[],calendar,message:calendar.summary,speech:calendar.summary}});
              return;
            }
            if (daily && briefRequest(b.message)) {
              event({type:"result",plan:{kind:"answer",bookingIds:[],view:"daily",message:briefText(await personalBrief())}});
              return;
            }
            const mac = await airPlan(b.message, undefined, {desktop:b.desktop===true});
            if (mac) {
              if (mac.items && !b.itemBrowser) {
                mac.message += "\n" + mac.items.map(item => item.name).join("\n");
                mac.privateMessage = true;
                delete mac.items;
              }
              const plan = controls.preview(mac, "jarvis:" + uid);
              if (mac.run && b.desktop===true) {
                setTimeout(()=>{
                  if(controls.waiting(plan.actionId,"jarvis:"+uid)) void assistant.requestHelp().catch(()=>{});
                },60000).unref();
              }
              event({type:"result",plan:{kind:"answer",bookingIds:[],...plan}});
              return;
            }
          }
          const route = hermesRoute(b.message);
          if (route && !route.delegate) {
            event({type:"progress",text:"Checking with Hermes…"});
            const proposal = route.report
              ? {message:await latestReview()}
              : await hermesPlan(route.request, { tasks, history, signal: controller.signal, sources: hermesSources });
            const plan = controls.preview(proposal, "jarvis:" + uid);
            event({type:"result",plan:{kind:"answer",bookingIds:[],...plan}});
            return;
          }
          if (route?.delegate) b.message = route.delegate;
          if (installed) {
            const response = await reelReply(uid, b.message, history);
            if (response) {
              event({ type: "result", plan: { kind: "answer", message: response, bookingIds: [] } });
              return;
            }
          }
          if (b.spoken === true && !route && !b.project && !topics(b.message,history).studio) {
            const quick = taskPreview(b.message, tasks);
            if (quick) {
              event({ type: "result", plan: controls.preview(quick, "jarvis:" + uid) });
              return;
            }
          }
          const dashboard = !route?.delegate && await projectAnswer(b.message, b.project, {
            history,
            ask: askPrivate,
            visible: b.visibleProjects,
            signal: controller.signal,
          });
          if (dashboard) {
            event({ type: "result", plan: dashboard });
            return;
          }
          const plan = await controls.prepare(
            b.message,
            history,
            "jarvis:" + uid,
            controller.signal,
          );
          if (plan) {
            event({ type: "result", plan });
            return;
          }
        }
        const scope = personalAccess ? topics(b.message, history) : {};
        const useKnowledge = personalAccess && (scope.admin || scope.studio);
        event({
          type: "progress",
          text: useKnowledge
            ? "Checking MexiCuts…"
            : "Reading current bookings…",
        });
        const data =
          scope.studio && !scope.admin ? { bookings: [] } : await snapshot();
        const consult = () =>
          knowledgeAnswer({
            ask: askPrivate,
            message: b.message,
            history,
            scope,
            data,
            db: adminConnection.db,
            signal: controller.signal,
          });
        const projectQuestion =
          !personalAccess && owner(identity) &&
          /\b(projects?|opportunities|what should i focus on|where am i at|what am i working on)\b/i.test(
            b.message,
          );
        let workReply =
          owner(identity) &&
          (await workCommand(b.message, tasks, async () => ({
            ...(await assistant.handle("today", {}, identity)),
            agenda:
              personalAccess && /brief/i.test(b.message)
                ? await appleBrief().catch(() => "Apple schedule unavailable.")
                : "",
            tasks: tasks.read(),
            tiktok: await viewTikTok(social).catch(() => null),
          })));
        if (installed && personalAccess && workReply && /brief/i.test(b.message))
          workReply = await reelReply(uid, b.message, history, workReply);
        const plan = validatePlan(
          workReply
            ? { kind: "answer", bookingIds: [], message: workReply }
            : useKnowledge
              ? { kind: "answer", bookingIds: [], message: await consult() }
              : owner(identity) && mentionsTikTok(b.message)
                ? {
                    kind: "answer",
                    bookingIds: [],
                    message: (await socialAnswer(b.message)).text,
                  }
                : projectQuestion
                  ? {
                      kind: "answer",
                      bookingIds: [],
                      message: (
                        await assistant.handle(
                          "ask",
                          { text: b.message },
                          identity,
                        )
                      ).text,
                    }
                  : (jarvis(b.message, data) ??
                    (personalAccess && !bookingQuestion(b.message, history)
                      ? {
                          kind: "answer",
                          bookingIds: [],
                          message: await consult(),
                        }
                      : await interpret(
                          b.message,
                          history,
                          data,
                          controller.signal,
                        ))),
          data,
        );
        event({
          type: "progress",
          text: ["cash", "accept", "create"].includes(plan.kind)
            ? "Change checked against live booking data."
            : "Answer ready.",
        });
        if (personalAccess && plan.kind === "cash") {
          event({
            type: "result",
            plan: {
              kind: "answer",
              bookingIds: [],
              message:
                "Use MexiCuts Admin to record cash and sync the payment sheet.",
            },
          });
        } else
          event({
            type: "result",
            plan: actionService.propose(
              plan,
              personalAccess ? "jarvis:" + uid : uid,
            ),
          });
      } catch (e) {
        event({ type: "error", error: e.message });
      } finally {
        if (!reviewing) busy = false;
        if (finish) finish({error:"No reply was returned."});
        else res.end();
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


if(daily){
  const compile=()=>daily.tick().catch(()=>console.warn("Daily brief refresh unavailable"));
  compile();
  setInterval(compile,5*60000).unref();
}
