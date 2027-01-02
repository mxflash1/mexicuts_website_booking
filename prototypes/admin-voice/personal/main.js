import { trackRequests } from "./request-status.js";
import { reelWindow } from "./reel-calendar.js";
import { conversationRoute, recentHistory } from "./work-intent.js";
import { calendarRequest, renderCalendar, naturalSpeech } from "./calendar.js";
import { briefRequest } from "./brief-intent.js";
import {
  localBoard,
  considerBoard,
  answerBoard,
  paint,
  priorities,
  nextBoard,
  dailyBoard,
} from "./dashboard.js";
let activeWorkId, videoUrl;
let activeBoard,
  boardQuestion,
  agenda,
  quickTurn = false,
  quickReply = "";
let calendarNavigation = 0;
async function navigateCalendar(day, view) {
  const current = activeBoard,
    request = ++calendarNavigation,
    epoch = turn;
  try {
    const board = await api("calendar", { day, view });
    if (
      current === activeBoard &&
      request === calendarNavigation &&
      epoch === turn
    )
      showScreen("focus", board);
  } catch (error) {
    if (
      current === activeBoard &&
      request === calendarNavigation &&
      epoch === turn
    )
      answer(error.message);
  }
}
function showScreen(mode, board = null) {
  if (compact) {
    if (mode === "overview") return void ask("Show my daily brief", false);
    $("focusBoard")?.remove();
    if (board) {
      const focus = element("div", "");
      focus.id = "focusBoard";
      $("answer").replaceChildren(focus);
      $("reply").hidden = false;
    } else {
      activeBoard = null;
      document.body.dataset.screen = "voice";
      return;
    }
  }
  document.body.dataset.screen = mode;
  activeBoard = board;
  if (board?.topic === "calendar") {
    renderCalendar($("focusBoard"), board, navigateCalendar, () => {
      closeHud();
      showScreen("voice");
    });
    return;
  }
  paint(
    board,
    () => {
      closeHud();
      showScreen("voice");
    },
    (project) => {
      closeHud();
      if (project?.reviewId)
        return ask("Open saved build " + project.reviewId, false);
      if (project) projectWindow([project], project.title);
      else work(true);
    },
  );
}
import { desktop, morning } from "./desktop.js";
const bridge = window.webkit?.messageHandlers?.jarvisDesktop;
const suite = /MexiSuite(?:IOS|Desktop)\//.test(navigator.userAgent);
const compact = !!bridge && navigator.userAgent.includes("MexiSuiteDesktop/");
let updateHud,
  opened = !bridge;
import { capture } from "./microphone.js";
import { layout } from "./layouts.js";
const $ = (id) => document.getElementById(id);
const notice = (text) => ($("notice").textContent = text);
let token,
  recognition,
  today,
  audio,
  player,
  busy = false,
  turn = 0,
  history = [],
  proposal;
function element(tag, text) {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
}
let clientTicket;
let muted = localStorage.getItem("jarvisMuted") === "yes";
const mute = element("button", "");
mute.id = "muteVoice";
function paintMute() {
  window.webkit?.messageHandlers?.jarvisMute?.postMessage(muted);
  mute.title = muted ? "Unmute Jarvis" : "Mute Jarvis";
  mute.setAttribute("aria-label", mute.title);
  mute.setAttribute("aria-pressed", String(muted));
  mute.innerHTML =
    '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-4v14l-5-4H3z"/><path d="' +
    (muted ? "M16 9l6 6m0-6-6 6" : "M16 8q4 4 0 8m3-11q7 7 0 14") +
    '"/></svg>';
}
function unlockAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    void audio.resume().catch(() => {});
  } catch {}
}
mute.onclick = () => {
  muted = !muted;
  localStorage.setItem("jarvisMuted", muted ? "yes" : "no");
  if (muted) {
    if (player) {
      player.stop();
      player = null;
    }
    if (nativeActive) stopNative();
    state("idle", "Voice muted");
  } else {
    unlockAudio();
    state("idle");
  }
  paintMute();
};
paintMute();
$("messageJarvis").before(mute);
function button(title, handler) {
  const b = element("button", title);
  b.onclick = () => run(b, handler);
  return b;
}
async function run(b, fn) {
  b.disabled = true;
  try {
    await fn();
  } catch (e) {
    notice(e.message);
    if (!$("queue").hidden) $("taskError").textContent = e.message;
    if (b.closest("article"))
      b.closest("article").querySelector("output").textContent = e.message;
  } finally {
    b.disabled = false;
  }
}
async function api(action, body = {}, retried = false) {
  const response = await fetch(
    ["speech", "chat", "apply"].includes(action)
      ? "/api/" + action
      : "/api/personal/" + action,
    {
      method: "POST",
      ...(body.requestId && action !== "request-status" ? {
        keepalive: new Blob([JSON.stringify(body)]).size < 60000,
        signal: AbortSignal.timeout(15000),
      } : action === "request-status" ? {signal: AbortSignal.timeout(10000)} : {}),
      headers: {
        "Content-Type":
          action === "transcribe"
            ? "application/octet-stream"
            : "application/json",
        "X-Voice-Token": token,
        "X-Jarvis-Client": "personal",
      },
      body: action === "transcribe" ? body : JSON.stringify(body),
    },
  );
  if (!response.ok) {
    const { error } = await response.json();
    if (
      response.status === 403 &&
      !retried &&
      error === "Refresh the page to start a local session."
    ) {
      await session();
      return api(action, body, true);
    }
    if (response.status === 401 || response.status === 403) {
      if (today) {
        location.reload();
      } else {
        $("retry").hidden = false;
      }
    }
    throw Object.assign(Error(error || "Connection failed."), {rejected:true});
  }
  if (action === "chat") {
    const events = (await response.text())
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    if (events[0]?.type === "accepted" && events[0].requestId === body.requestId) return events[0];
    const result = events.find((e) => e.type === "result");
    if (!result)
      throw Error(
        events.find((e) => e.type === "error")?.error || "Try again.",
      );
    return result.plan;
  }
  return ["speech", "review-video"].includes(action)
    ? response.blob()
    : response.json();
}
async function session() {
  token = (await (await fetch("/api/session")).json()).csrf;
}
function message(m) {
  const a = element("article", "");
  a.dataset.id = m.id;
  a.append(
    element("strong", [m.customerMatch, m.from].filter(Boolean).join(" · ")),
    element("p", m.body),
    element(
      "small",
      new Date(m.date).toLocaleString("en-AU", {
        timeZone: "Australia/Brisbane",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      }),
    ),
  );
  const output = element("output", "");
  const dismiss = button("Dismiss", async () => {
    await api("dismiss", { id: m.id });
    await refresh();
  });
  if (m.blocked) {
    a.append(
      element("p", "Replies blocked by client preference."),
      dismiss,
      output,
    );
    return a;
  }
  const text = element("textarea", "");
  text.maxLength = 1000;
  text.dataset.id = m.id;
  text.placeholder = "Reply or give instructions…";
  text.setAttribute("aria-label", "Reply to " + m.from);
  const draft = button("Draft reply", async () => {
    output.textContent = "Drafting…";
    const before = text.value;
    const result = await api("draft", { id: m.id, text: before });
    if (before === text.value) {
      text.value = result.text;
      output.textContent = "Review before sending.";
    } else output.textContent = "Kept your edit.";
  });
  const send = button("Send SMS", async () => {
    const reply = text.value.trim();
    if (!reply) {
      text.focus();
      return;
    }
    if (!confirm("Send this SMS to " + m.from + "?\n\n" + reply)) return;
    const result = await api("reply", {
      id: m.id,
      text: reply,
      confirmed: true,
    });
    a.replaceChildren(element("p", "SMS submitted · " + result.status));
    await refresh();
  });
  send.className = "primary";
  const nav = element("nav", "");
  nav.append(draft, send, dismiss);
  a.append(text, nav, output);
  return a;
}

$("launcher").innerHTML = layout();
const orb = document.querySelector(".core");
orb.disabled = true;
function state(name, label = "") {
  document.body.dataset.state = name;
  orb.setAttribute(
    "aria-label",
    name === "listening"
      ? "Stop listening"
      : name === "speaking"
        ? "Stop speaking"
        : "Talk to Jarvis",
  );
  notice(label);
}
let conversation,
  restartTimer,
  nativeActive = false,
  nativeEpoch = 0,
  quickResume = false;
function stopNative() {
  if (!nativeActive) return;
  nativeActive = false;
  nativeEpoch++;
  void bridge.postMessage("end-session").catch(() => {});
}
function endVoice(message = "") {
  stop();
  notice(message);
}
$("endVoice").onclick = () => endVoice("Voice ended.");
function stop() {
  stopNative();
  clearTimeout(restartTimer);
  conversation?.stream?.getTracks().forEach((track) => track.stop());
  conversation = null;
  $("endVoice").hidden = true;
  turn++;
  const mic = recognition;
  recognition = null;
  mic?.abort();
  if (player) {
    player.stop();
    player = null;
  }
  window.speechSynthesis?.cancel();
  state("idle");
}
function work(open) {
  if (open && today) void refresh().catch(() => {});
  $("queue").hidden = !open;
  $("openQueue").setAttribute("aria-expanded", String(open));
  $("reply").hidden = open || !$("answer").textContent;
  $("taskError").textContent = "";
}
function keyboard(open) {
  if (bridge && !compact) return;
  $("compose").hidden = !open;
  $("messageJarvis").setAttribute("aria-pressed", String(open));
  if (open) $("message").focus();
  else $("message").blur();
}
$("openQueue").onclick = () => {
  stop();
  keyboard(false);
  work($("queue").hidden);
};
$("messageJarvis").onclick = () => {
  stop();
  work(false);
  const opening = $("compose").hidden;
  keyboard(opening);
  if (!opening && !proposal) answer("");
};
function displayWork() {
  updateHud?.(today);
  if (
    activeBoard &&
    !["answer", "custom", "daily", "capabilities", "calendar"].includes(
      activeBoard.topic,
    )
  ) {
    const board =
      activeBoard.topic === "next"
        ? nextBoard(today, agenda)
        : localBoard(boardQuestion, today, activeBoard.topic);
    if (board) showScreen("focus", board);
  }
  const existing = new Map(
    [...$("listing").querySelectorAll("textarea")].map((t) => [
      t.dataset.id,
      t.value,
    ]),
  );
  const list = $("listing");
  list.replaceChildren();
  const tasks = today.tasks.filter((t) => !t.done);
  const requests = today.requests || [];
  const count = tasks.length + requests.length + today.messages.length;
  $("openQueue").textContent = count ? "Work · " + count : "Work";
  for (const job of today.jobs || []) {
    list.append(
      button(
        job.title + " · " + job.state + " — " + (job.goal || job.stage),
        () => ask("Check job " + job.id, false),
      ),
    );
  }
  if (!today.inboxOnline) list.append(element("p", "Texts unavailable"));
  if (!today.requests) list.append(element("p", "Bookings unavailable"));
  for (const m of today.messages) {
    const card = message(m);
    const text = card.querySelector("textarea");
    if (text) text.value = existing.get(m.id) || "";
    list.append(card);
  }
  for (const b of requests) {
    list.append(
      button("Review · " + b.name + " · " + b.timeSlot, () => {
        work(false);
        return ask(
          "Show pending bookings for " + b.name + " at " + b.timeSlot,
          false,
        );
      }),
    );
  }
  for (const t of tasks) {
    const check = button(t.text, async () => {
      today.tasks = await api("task", { type: "check", id: t.id, done: true });
      displayWork();
      const undo = button("Undo", async () => {
        today.tasks = await api("task", {
          type: "check",
          id: t.id,
          done: false,
        });
        displayWork();
      });
      list.append(undo);
    });
    check.className = "task";
    check.setAttribute("aria-label", "Complete " + t.text);
    list.append(check);
  }
  if (!list.childElementCount) list.append(element("p", "All clear."));
}
let refreshId = 0,
  lastSnapshot = 0,
  warming;
function warmSnapshot() {
  if (!warming && Date.now() - lastSnapshot > 60000)
    warming = refresh()
      .catch(() => {
        notice("Live work unavailable. Check your connection.");
      })
      .finally(() => {
        warming = null;
      });
  return warming;
}
async function refresh() {
  if(suite) {
    today={tasks:[],messages:[],requests:[]};
    lastSnapshot=Date.now();
    $("openQueue").hidden=true;
    $("messageJarvis").hidden=$("retry").hidden=orb.disabled=false;
    return;
  }
  const id = ++refreshId;
  const data = await api("today", { desktop: !!bridge });
  if (id !== refreshId) return;
  today = data;
  lastSnapshot = Date.now();
  displayWork();
  $("openQueue").hidden = $("messageJarvis").hidden = false;
  $("retry").hidden = true;
  orb.disabled = false;
  morningBrief();
}
let selectedProject,
  visibleProjects = [];
function projectWindow(items, message) {
  $("reply").hidden = false;
  const panel = $("answer");
  $("reply").classList.add("projects");
  const date = (value) =>
    value
      ? new Date(value + "T12:00:00Z").toLocaleDateString("en-AU", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        })
      : "Undated";
  function show(project) {
    selectedProject = project?.id;
    visibleProjects = (project ? [project] : items).map((item) => item.id);
    const bar = element("div", "");
    bar.className = "projectBar";
    const close = button("×", () => {
      stop();
      selectedProject = undefined;
      visibleProjects = [];
      answer("");
      orb.focus();
    });
    close.setAttribute("aria-label", "Close projects");
    bar.append(
      project
        ? button("‹ Projects", () =>
            items.length === 1 ? ask("Show my projects", false) : show(),
          )
        : element("strong", "Projects · " + items.length),
      close,
    );
    panel.replaceChildren(bar);
    if (message && (items.length === 1 || !project)) {
      const reply = element("div", message);
      reply.className = "projectPaper";
      panel.append(reply);
    }
    if (!project) {
      for (const p of items) {
        const row = button("", () => show(p));
        row.className = "projectRow";
        row.append(
          element("strong", p.title),
          element("small", date(p.updates[0]?.date)),
          element(
            "span",
            p.updates[0]?.summary || p.status || "No update recorded",
          ),
        );
        panel.append(row);
      }
    } else {
      const paper = element("div", "");
      paper.className = "projectPaper";
      paper.append(element("h2", project.title));
      if (project.status) paper.append(element("p", project.status));
      for (const [label, body] of [
        ["Latest update", project.updates[0]?.summary],
        ["Next step", project.next],
        ["Blockers", project.blockers],
      ]) {
        paper.append(
          element(
            "h3",
            label +
              (label === "Latest update"
                ? " · " + date(project.updates[0]?.date)
                : ""),
          ),
          element("p", body || "Not recorded"),
        );
      }
      if (project.updates.length > 1) {
        const more = element("details", "");
        more.append(element("summary", "Earlier updates"));
        for (const u of project.updates.slice(1))
          more.append(element("h3", date(u.date)), element("p", u.summary));
        paper.append(more);
      }
      paper.append(element("small", "Second Brain / Projects / " + project.id));
      panel.append(paper);
    }
    $("reply").scrollTop = 0;
  }
  show(items.length === 1 ? items[0] : undefined);
}
function linkText(node,text) {
  const parts=String(text).split(/(https:\/\/[^\s<>"'()\]]+)/gi);
  node.replaceChildren();
  parts.forEach((part,i)=>{
    if(i%2){
      try{
        const url=new URL(part.replace(/[.,;!?]+$/,""));
        if(url.protocol==="https:"&&!url.username&&!url.password){
          const link=element("a",url.hostname+" ↗");
          link.href=url.href;link.target="_blank";link.rel="noopener noreferrer";
          link.title=url.href;node.append(link);return;
        }
      }catch{}
    }
    node.append(document.createTextNode(part));
  });
}
async function presentVisual(output,id,preferred,isJob=false){
  if(!id)return;
  const {files,jobId}=await api("preview",{id});
  if(!files?.length||!output.isConnected)return;
  const pane=element("section",""),bar=element("div",""),host=element("div","");
  pane.className="visualPane";bar.className="visualBar";host.className="visualHost";
  const title=element("strong",""),expand=button("Expand",()=>{
    const full=pane.classList.toggle("expanded");
    expand.textContent=full?"Fit":"Expand";
    $("reply").scrollTop=0;
  });
  function select(file){
    title.textContent=file.name;
    const image=/\.(?:png|jpe?g|gif|webp)$/i.test(file.name);
    const view=element(image?"img":"iframe","");
    if(image)view.alt=file.name;
    else{view.title=file.name;view.setAttribute("sandbox","");}
    view.referrerPolicy="no-referrer";view.src=file.src;
    host.replaceChildren(view);
  }
  bar.append(title);
  if(files.length>1){
    const picker=element("select","");picker.setAttribute("aria-label","Preview file");
    for(const f of files)picker.append(new Option(f.name,f.name));
    picker.value=files.find(f=>f.name===preferred)?.name||files[0].name;
    picker.onchange=()=>select(files[picker.selectedIndex]);
    bar.append(picker);
  }
  if(jobId&&!isJob)bar.append(button("Review update",()=>ask("Review saved update "+jobId,false)));
  bar.append(expand);pane.append(bar,host);
  if(!isJob){
    const report=element("details","");
    report.append(element("summary","Report and files"),...output.childNodes);
    output.append(report);
  }
  if(isJob)output.querySelector(".jobReview").after(pane);else output.prepend(pane);
  select(files.find(f=>f.name===preferred)||files[0]);
  $("reply").scrollTop=0;
}

function answer(text) {
  if (videoUrl) {
    URL.revokeObjectURL(videoUrl);
    videoUrl = undefined;
  }
  $("reply").classList.remove("projects");
  linkText($("answer"),text || "");
  $("review").replaceChildren();
  $("reply").hidden = !$("queue").hidden || !text;
  $("reply").scrollTop = 0;
}
function review(plan) {
  const area = $("review");
  for (const b of plan.bookings || []) {
    const label = [
      b.name,
      b.timeSlot,
      b.service,
      b.price == null ? "" : "$" + b.price,
    ]
      .filter(Boolean)
      .join(" · ");
    area.append(
      plan.kind === "clarify"
        ? button(label, () =>
            ask(
              "I mean " + b.name + ", booking " + b.id + ", at " + b.timeSlot,
              false,
            ),
          )
        : element("p", label),
    );
  }
  for (const d of plan.drafts || [])
    area.append(element("p", "Draft · " + d.text));
  if (!plan.actionId) return;
  proposal = plan;
  const a = plan.appointment;
  if (a)
    area.append(
      element(
        "p",
        [a.name, a.phone, a.service, a.date, a.time, "$" + a.price].join(" · "),
      ),
    );
  area.append(
    button(
      plan.confirmLabel ||
        (plan.kind === "accept"
          ? "Accept booking" + (plan.bookings.length > 1 ? "s" : "")
          : "Confirm booking"),
      () => resolve(true),
    ),
    button("Cancel", () => resolve(false)),
  );
}
async function resolve(confirmed) {
  if (!proposal || busy) return;
  const { actionId, privateMessage } = proposal;
  proposal = null;
  stop();
  if (!confirmed) {
    cancelMac(actionId);
    answer("");
    return;
  }
  busy = true;
  answer("Saving…");
  try {
    const result = await api("apply", { actionId, confirmed: true });
    const receipt=result.receipt?" · Receipt "+result.receipt:"";
    answer([result.message, result.warning].filter(Boolean).join(" ")+receipt);
    if(privateMessage){$("answer").textContent=result.message+receipt;inboxSelection=undefined;return;}
    history.push({ role: "assistant", text: result.message });
    void speak(result.message, turn, false);
    if (
      bridge &&
      /^Opened (?:a separate Codex|the search)/.test(result.message)
    )
      void bridge.postMessage("corner");
    await refresh();
  } catch (e) {
    answer(e.message);
  } finally {
    busy = false;
  }
}
// Prepare the following sentence while the current one plays.
function speechParts(text) {
  const parts = [];
  for (const sentence of text
    .slice(0, 2400)
    .split(/(?<=[.!?])\s+(?=[A-Z0-9“])/)) {
    if (parts.length && parts.at(-1).length + sentence.length < 65)
      parts[parts.length - 1] += " " + sentence;
    else parts.push(sentence);
  }
  return parts;
}
async function prepareSpeech(text) {
  try {
    const wav = await api("speech", { text });
    return await audio.decodeAudioData(await wav.arrayBuffer());
  } catch {
    return null;
  }
}
async function speak(text, id, continueSession) {
  if (muted) {
    if (quickTurn) {
      quickReply = text;
      quickResume = false;
    }
    return;
  }
  text = naturalSpeech(text);
  if (quickTurn) {
    quickReply = text;
    quickResume = continueSession;
    return;
  }
  if (id !== turn || document.hidden) return;
  state("speaking", "Preparing voice…");
  try {
    if (!audio) throw Error();
    await audio.resume();
    if (id !== turn) return;
    const parts = speechParts(text);
    let prepared = prepareSpeech(parts[0]);
    for (let i = 0; i < parts.length; i++) {
      const buffer = await prepared;
      if (id !== turn || document.hidden) return;
      if (muted) return;
      if (!buffer) throw Error();
      state("speaking");
      const source = (player = audio.createBufferSource());
      source.buffer = buffer;
      source.connect(audio.destination);
      const done = new Promise((resolve) => {
        source.onended = resolve;
      });
      source.start();
      if (i + 1 < parts.length) prepared = prepareSpeech(parts[i + 1]);
      await done;
      source.disconnect();
      if (id !== turn) return;
      player = null;
    }
    if (!continueSession || !conversation || document.hidden) return endVoice();
    state("idle");
    restartTimer = setTimeout(() => {
      if (id === turn && conversation && !document.hidden && !busy) listen();
    }, 250);
  } catch {
    if (id === turn)
      endVoice("Local voice unavailable. Your reply is on screen.");
  }
}
function stopPhrase(text) {
  return /^(?:(?:hey|okay|ok) )?(?:jarvis[, ]+)?(?:please )?(?:stop(?: listening)?|end (?:voice|conversation|session|chat)|goodbye|that['’]s all)(?:[, ]+(?:jarvis|please))?[.!?]*$/i.test(
    text.trim(),
  );
}
function heard(text) {
  if (stopPhrase(text)) return endVoice("Voice ended.");
  if (text.trim()) void ask(text, true);
  else endVoice("No speech detected. Tap to start again.");
}
async function getAgenda(request = true) {
  const local = await bridge
    .postMessage(request ? "agenda" : "agenda-refresh")
    .catch(() => null);
  if (local?.eventList && local?.reminderList) return local;
  return { ...(await api("agenda").catch(() => null)), ...local };
}
const tracker = trackRequests(api, bridge, ({plan, text}) => {
  if (!opened || document.hidden || proposal || quickTurn) return false;
  work(false);
  void displayPlan(plan, text || "", false, turn, conversationRoute(text || "", history), true)
    .catch(error => answer(error.message));
  return true;
});
let inboxSelection;
async function ask(raw, spoken) {
  const text = raw.trim();
  if (!text || busy) return;
  if (
    !suite && bridge &&
    /^(?:back to voice|(?:close|hide|dismiss)(?: the)? dashboard|show (?:the )?(?:orb|voice orb)|go back)[.!?]*$/i.test(
      text,
    )
  ) {
    closeHud();
    showScreen("voice");
    return;
  }
  if (
    !suite && bridge &&
    /^(?:(?:please |jarvis[ ,]+)?(?:show(?: me)?|open|bring up|display) (?:the |my |a )?)?(?:native )?(?:dashboard|overview|hud)[.!?]*$/i.test(
      text,
    )
  ) {
    closeHud();
    showScreen("overview");
    void syncHud();
    return;
  }
  if (proposal?.socialId && /^confirm send[.!?]*$/i.test(text))
    return resolve(true);
  if (proposal) cancelMac(proposal.actionId);
  if (!spoken && !muted) unlockAudio();
  if (spoken) turn++;
  else stop();
  const id = turn;
  work(false);
  proposal = null;
  busy = true;
  $("compose").querySelector("button").disabled = true;
  if (!spoken) answer("");
  state(
    "thinking",
    spoken
      ? "Heard “" + (text.length > 70 ? text.slice(0, 67) + "…" : text) + "”"
      : "Thinking…",
  );
  try {
    if (suite) {
      const plan=await tracker.send({suite:true,selection:inboxSelection,message:text,spoken:spoken===true,history:recentHistory(history)});
      if (!plan) {state("idle");return;}
      tracker.finish(id===turn);
      if(id===turn) await displayPlan(plan,text,spoken,id,"suite");
      return;
    }
    const macBrowse =
      /\b(?:files?|folders?|downloads|desktop|documents|applications|apps|pictures|movies)\b|(?:\.| dot )(?:pdf|docx|txt|md|png|jpe?g|xlsx|csv|mov|mp4|pptx)\b|(?:^| )~?\//i.test(
        text,
      ) &&
      /\b(?:what|show|list|open|find|locate|reveal|browse|read)\b/i.test(text);
    const creating =
      /^(?:(?:hey )?jarvis[, ]+)?(?:(?:can|could|would) you |i (?:want|need) you to )?(?:please )?(?:build|start building|begin building|start making|develop|code|prototype|create|write|make|save|remember|capture|design|continue building|keep building|revise the last build|update the last build|(?:show|open|pull up|bring up).{0,20}(?:latest|last|recent) (?:work|build|creation|artifact|saved project))\b/i.test(
        text,
      );
    if (
      clientTicket &&
      !/^(?:reply|send|tell|say|cancel|dismiss|skip|no\b|never mind)/i.test(
        text,
      )
    )
      clientTicket = undefined;
    const route = conversationRoute(text, history);
    const direct =
      route === "recall" || route === "work" ||
      /^(?:(?:hey )?jarvis[, ]+)?(?:(?:can|could|would) you )?(?:please )?(?:show|display|preview|open|visit|go to|pull up|bring up|let me see)(?: me)? .*(?:reels? (?:calendar|schedule)|preview|what (?:it|this|that) looks like|\.html\b|https:\/\/|[\w-]+\.[a-z]{2,}\b)/i.test(text) ||
      /^(?:show|open|preview)(?: me)? (?:it|this|that)(?: visually| in jarvis| on screen)?[.!?]*$/i.test(text) ||
      calendarRequest(
        text,
        new Date(Date.now() + 36000000).toISOString().slice(0, 10),
        activeBoard?.topic,
      ) ||
      /^(?:show|open|pull up|list) (?:me )?(?:my |the )?(?:saved work|saved builds?|jarvis work|builds)\b/i.test(
        text,
      ) ||
      clientTicket ||
      /\b(?:mexi ?cuts|client) (?:social )?(?:dms|direct messages|enquiries)\b/i.test(
        text,
      ) ||
      creating ||
      macBrowse ||
      /\bi[ -]?messages?\b|\b(?:download|install)\b/i.test(text) ||
      (/\b(?:instagram|tik[ -]?tok)\b/i.test(text) &&
        /\b(?:dms?|messages?|inbox|reply|draft|connect)\b/i.test(text));
    const launch =
      bridge &&
      !direct &&
      text.match(
        /^(?:(?:hey )?jarvis[, ]+)?(?:(?:can|could|would) you )?(?:please )?(?:open|launch) (?:up )?(?:the )?(.+?)(?: app)?(?: on (?:my |the )?(?:computer|mac|laptop|macbook air))?(?:,? please)?[.!?]*$/i,
      );
    if (launch && (await bridge.postMessage("open:" + launch[1]))) {
      closeHud();
      showScreen("voice");
      return;
    }
    if (bridge && (!compact || briefRequest(text)) && !direct) {
      let board;
      if (
        /^(?:what can you do|(?:show|check|list)(?: me)? (?:your |my )?(?:tools|capabilities|connections|integrations|system status)|system status)[?.! ]*$/i.test(
          text,
        )
      ) {
        board = await api("capabilities");
      } else if (briefRequest(text)) {
        const [record, local] = await Promise.all([api("daily"), getAgenda()]);
        board = dailyBoard(record, local);
      } else if (priorities(text)) {
        const load = getAgenda();
        await warmSnapshot();
        if (!today) await refresh();
        agenda = await load;
        board = nextBoard(today, agenda);
      } else {
        if (
          warming &&
          /bookings?|appointments?|revenue|projects?|tasks?|schedule|today|tomorrow/i.test(
            text,
          )
        )
          await warming;
        board = localBoard(text, today, activeBoard?.topic);
      }
      if (!board && !compact && !spoken && considerBoard(text, activeBoard)) {
        const question =
          text +
          (activeBoard
            ? " Previous question: " +
              boardQuestion +
              " Previous view: " +
              activeBoard.title +
              " Visible summary: " +
              activeBoard.summary.slice(0, 450) +
              " Recent conversation: " +
              JSON.stringify(history.slice(-4)).slice(0, 800)
            : "");
        const response = await tracker.send({
          question: question.slice(0, 2000),
        }, "board").catch(() => null);
        if (response === undefined) { state("idle"); return; }
        tracker.finish(id === turn);
        if (id !== turn) return;
        const result = response?.board || response;
        if (result?.topic === "custom") board = result;
        if (result?.topic === "voice" && result.summary) {
          if (!activeBoard) showScreen("voice");
          state("idle");
          answer(result.summary);
          history.push(
            { role: "user", text },
            { role: "assistant", text: result.summary },
          );
          history = recentHistory(history);
          void speak(result.summary, id, spoken);
          return;
        }
      }
      if (board) {
        if (id !== turn) return;
        selectedProject = undefined;
        visibleProjects = [];
        answer("");
        state("idle");
        boardQuestion = text;
        showScreen("focus", board);
        history.push(
          { role: "user", text },
          { role: "assistant", text: board.summary },
        );
        history = recentHistory(history);
        void speak(board.summary, id, spoken);
        return;
      }
    }
    if (creating) state("thinking", "Working on your request…");
    const plan = await tracker.send({
      desktop: !!bridge,
      previousTopic: activeBoard?.topic,
      workId: activeWorkId,
      privateInbox: true,
      itemBrowser: true,
      socialId: clientTicket,
      message:
        activeBoard?.topic === "daily" &&
        /Willow Voice/i.test(activeBoard.summary.split(/\n|Today you/)[0]) &&
        /^(?:(?:can|could|would) you )?(?:please )?(?:download|install) (?:it|that)(?: (?:on|onto|to|for) (?:my |the )?(?:home )?(?:laptop|mac|computer))?[.!?]*$/i.test(
          text,
        )
          ? "download Willow Voice on my laptop"
          : text,
      spoken: spoken === true,
      history: recentHistory(history),
      project: selectedProject,
      visibleProjects,
    });
    if (!plan) { state("idle"); return; }
    tracker.finish(id === turn);
    if (id === turn) await displayPlan(plan, text, spoken, id, route);
  } catch (e) {
    if (id !== turn) return;
    endVoice();
    answer(e.message);
    if (bridge && !briefRequest(text)) offerMacTask(text);
  } finally {
    busy = false;
    $("compose").querySelector("button").disabled = false;
  }
}
async function displayPlan(plan, text, spoken, id, route, silent = false) {
  const say = silent ? () => {} : speak;
    if (id !== turn) return;
    if (plan.board?.topic === "custom") {
      answer("");
      state("idle");
      showScreen("focus", plan.board);
      return;
    }
    if (plan.view === "reels") {
      closeHud();
      if (quickTurn) await bridge.postMessage("reveal");
      return await reels.show();
    }
    if (
      bridge &&
      !plan.actionId &&
      !suite && route !== "recall" &&
      (plan.view === "daily" ||
        (/\b(?:daily|morning) brief(?:ing)?\b/i.test(plan.message) &&
          /(?:don['’]t have access|no access|can['’]t access|cannot access|unable to access)/i.test(
            plan.message,
          )))
    ) {
      const [record, local] = await Promise.all([api("daily"), getAgenda()]);
      if (id !== turn) return;
      const board = dailyBoard(record, local);
      answer("");
      state("idle");
      boardQuestion = text;
      showScreen("focus", board);
      history = recentHistory([...history, {role:"user", text}, {role:"assistant", text:board.summary}]);
      void say(board.summary, id, spoken);
      return;
    }
    if(plan.updates){
      state("idle");answer(plan.message);
      for(const option of plan.updates)$("review").append(button(option.title,()=>ask("Review saved update "+option.id,false)));
      void say(plan.message,id,spoken);return;
    }
    if (plan.work) {
      const w = plan.work;
      activeWorkId = w.path?.match(/^Notes\/Jarvis Work\/(.+)$/)?.[1];
      state("idle");
      answer(w.title);
      const output = element("div", "");
      output.className = "savedWork";
      output.append(
        element(
          "small",
          w.video
            ? "Private review · " +
                (w.reviewDay
                  ? new Date(w.reviewDay + "T12:00Z").toLocaleDateString(
                      "en-AU",
                      { dateStyle: "full", timeZone: "UTC" },
                    )
                  : "Saved in your Second Brain")
            : w.path || plan.message,
        ),
        element(
          "p",
          w.list?.length
            ? ""
            : w.video
              ? w.text.replace(/^\[Watch the Reel\]\(\.\/Reel\.mp4\)\s*/, "")
              : w.text,
        ),
      );
      for (const entry of w.list || []) {
        const date = new Date(Number(entry.id.split("-")[0])).toLocaleString(
          "en-AU",
        );
        output.append(
          button(entry.title + " · " + date, () =>
            ask("Open saved build " + entry.id, false),
          ),
        );
      }
      if (plan.job) {
        let job = plan.job;
        const status = output.querySelector("p"),
          label = output.querySelector("small");
        status.setAttribute("role", "status");
        const clock = element("small", ""),
          log = element("ol", ""),
          actions = element("div", ""),
          review = element("div", "");
        log.className = "jobLog";
        log.setAttribute("aria-label", "Recent job activity");
        actions.className = "jobActions";
        review.className = "jobReview";
        if (job.goal) output.prepend(element("p", job.goal));
        output.append(clock, log, actions, review);
        function showActivity() {
          const now = Date.now(),
            age = Math.max(0, Math.floor((now - job.updated) / 1000));
          const active = ["running", "queued"].includes(job.state);
          label.textContent = "Background work · " + job.state;
          status.textContent = job.stage;
          clock.textContent = Number.isFinite(age)
            ? (active
                ? "Elapsed " +
                  Math.floor((now - Number(job.id.split("-")[0])) / 60000) +
                  "m · "
                : "") +
              "Last activity " +
              (age < 60 ? age + "s" : Math.floor(age / 60) + "m") +
              " ago" +
              (active && age >= 120
                ? " · No new activity reported. This step may be waiting."
                : "")
            : "";
          clock.className = active && age >= 120 ? "quietJob" : "";
          const rows = (job.activity || [])
            .slice()
            .reverse()
            .map(({ at, text }) => {
              const row = element("li", "");
              row.append(
                element(
                  "time",
                  new Date(at).toLocaleTimeString("en-AU", { hour12: false }),
                ),
                element("span", text),
              );
              return row;
            });
          log.replaceChildren(...rows);
        }
        const update = (action, data = {}) =>
          api("upgrade", { jobId: job.id, action, ...data });
        async function observeInstall() {
          if (!output.isConnected) return;
          try {
            const info = await update("status");
            review.replaceChildren(element("p", info.message));
            if (info.state === "installed") {
              status.textContent = "Home server updated.";
              review.append(button("Reload Jarvis", () => location.reload()));
              return;
            }
            if (info.state === "failed") {
              offer();
              return;
            }
          } catch {
            review.textContent = "Reconnecting to Jarvis after restart…";
          }
          setTimeout(observeInstall, 2500);
        }
        function offer() {
          actions.replaceChildren(
            button("Review changes", () => showUpdate()),
          );
        }
        async function showUpdate(weekly=false) {
              review.textContent="Checking the saved changes…";
              output.prepend(actions,review);
              $("reply").scrollTop=0;
              try {
                const proposal = await update("review",{weekly});
                const report=element("details","");
                report.append(element("summary","Build report and affected files"),element("p",proposal.report),element("pre",proposal.files.join("\n")));
                const settings=element("div","");
                if(proposal.supportsWeekly){
                  const check=document.createElement("input");check.type="checkbox";check.checked=!!proposal.weekly;
                  check.onchange=()=>{check.disabled=true;void showUpdate(check.checked)};
                  const label=element("label","");
                  label.append(check,element("span","Prepare three private Reel drafts every Monday"));
                  settings.append(element("strong","Monday Reel calendar and review"),label,element("p",proposal.weekly?"Starts 11 January at 5 am Brisbane time. Drafts go to My Edits for Monday, Wednesday and Friday. No automatic posting.":"Weekly preparation is off. Install the calendar alone or tick the box to include private drafts."));
                }
                const details = element("details", "");
                details.append(
                  element(
                    "summary",
                    "View exact changes · " + proposal.files.length + " files",
                  ),
                  element("pre", proposal.diff),
                );
                const approve = button("Approve & install", async () => {
                  actions.replaceChildren();
                  review.textContent = "Checking the approved version…";
                  try {
                    await update("approve-install", {
                      token: proposal.token,
                      digest: proposal.digest,
                      weekly:!!proposal.weekly,
                    });
                    await observeInstall();
                  } catch (e) {
                    review.textContent = e.message;
                    offer();
                  }
                });
                review.replaceChildren(
                  settings,
                  element("p","Install on the home server? Jarvis will back up the files and restart. No GitHub push is needed."),
                  ...(proposal.native?.length?[element("small","Separate device build excluded · "+proposal.native.join(", "))]:[]),
                  element("div",""),
                  approve,
                  button("Keep private", () => {
                    review.textContent="Saved privately. No changes installed.";
                    offer();
                  }),
                  report,details,
                );
                actions.replaceChildren();
              } catch (e) {
                review.textContent = e.message;
                offer();
              }
        }
        async function finish() {
          actions.replaceChildren();
          for (const entry of (job.outputs || []).filter(
            (e) => !w.list?.some((x) => x.id === e.id),
          ))
            output.append(
              button("Open " + entry.title, () =>
                ask("Open saved build " + entry.id, false),
              ),
            );
          if (job.state === "blocked" || job.state === "cancelled")
            actions.append(
              button("Retry", () => ask("Retry job " + job.id, false)),
            );
          if(job.state==="ready" && job.outputs?.[0] && job.type!=="produce"){
            activeWorkId=job.outputs[0].id;
            void presentVisual(output,activeWorkId,null,true).catch(()=>{});
          }
          if (job.state === "ready" && job.type === "code") {
            status.textContent =
              "Your update is ready. Would you like to review it for installation?";
            try {
              const info = await update("status");
              if (["installing", "installed"].includes(info.state))
                return observeInstall();
              if (info.state === "failed") review.textContent = info.message;
            } catch {}
            output.prepend(actions,review);
            if(plan.reviewUpdate)await showUpdate();else offer();
          }
        }
        async function poll() {
          if (!output.isConnected) return;
          try {
            const next = (await api("job", { jobId: job.id })).job;
            if (!output.isConnected) return;
            if (!next) throw Error();
            job = next;
            showActivity();
            if (["ready", "blocked", "cancelled"].includes(job.state))
              return finish();
          } catch {
            status.textContent = "Reconnecting to the home server…";
          }
          setTimeout(poll, 3000);
        }
        showActivity();
        if (["queued", "running"].includes(job.state)) {
          actions.append(
            button("Stop job", () => ask("Stop job " + job.id, false)),
          );
          setTimeout(poll, 1200);
        } else void finish();
      }
      if (w.video) {
        const movie = document.createElement("video");
        movie.controls = true;
        movie.playsInline = true;
        movie.style.display = "block";
        movie.style.margin = "0 auto 12px";
        movie.style.maxWidth = "100%";
        movie.style.height = "min(54vh, 590px)";
        movie.style.aspectRatio = "9/16";
        const loading = element("small", "Loading private preview…");
        output.prepend(movie, loading);
        api("review-video", { id: w.video })
          .then((blob) => {
            if (!movie.isConnected) return;
            videoUrl = URL.createObjectURL(blob);
            movie.src = videoUrl;
            loading.remove();
          })
          .catch(() => {
            loading.textContent =
              "Couldn’t load the video. Reopen the saved cut to retry.";
          });
      }
      const html = w.files.find((f) => f.name.endsWith(".html"));
      if (html && !activeWorkId) {
        // Recreate only passive text and form elements. Never execute generated
        // code, load external resources, or inherit attributes in the Jarvis page.
        const template = document.createElement("template");
        template.innerHTML = html.content;
        const preview = element("section", "");
        preview.className = "workPreview";
        const copy = (node, parent) => {
          if (node.nodeType === 3) {
            parent.append(document.createTextNode(node.textContent));
            return;
          }
          const tag = node.localName;
          if (
            !tag ||
            [
              "script",
              "style",
              "link",
              "iframe",
              "title",
              "object",
              "template",
              "noscript",
              "svg",
            ].includes(tag)
          )
            return;
          const child = element(
            /^(?:h[1-6]|div|section|article|span|p|em|strong|li|ul|ol|table|tr|td|th|thead|tbody|small|label|input|button|pre|br|hr|output|select|option)$/.test(
              tag,
            )
              ? tag
              : "div",
            "",
          );
          if (["input", "select", "button"].includes(tag)) {
            child.disabled = true;
            child.placeholder = node.getAttribute("placeholder") || "";
            if (tag === "input") child.value = node.getAttribute("value") || "";
          }
          parent.append(child);
          for (const part of node.childNodes) copy(part, child);
        };
        for (const part of template.content.childNodes) copy(part, preview);
        output.prepend(
          element("small", "Layout preview · controls disabled"),
          preview,
        );
      }
      for (const file of w.files) {
        const details = element("details", "");
        details.append(
          element("summary", file.name),
          element("pre", file.content),
        );
        output.append(details);
      }
      $("review").append(output);
      if(!plan.job && !w.video && activeWorkId){
        const summary=output.querySelector("p");
        if(summary)linkText(summary,summary.textContent);
        void presentVisual(output,activeWorkId,w.preferred).catch(()=>{if(output.isConnected)output.prepend(element("p","Preview unavailable. Reopen this work to retry."))});
      }
      history.push(
        { role: "user", text },
        {
          role: "assistant",
          text: plan.message + " · " + w.title + " · " + (w.path || ""),
        },
      );
      history = recentHistory(history);
      if (quickTurn) await bridge.postMessage("reveal");
      void say(plan.speech || plan.message, id, spoken);
      return;
    }
    if (plan.opened || plan.items) {
      state("idle");
      if (!silent && plan.opened && bridge) {
        closeHud();
        showScreen("voice");
        await bridge.postMessage("corner");
        return;
      }
      answer(plan.message);
      for (const item of plan.items || []) {
        const row = element("div", "");
        row.className = "macItem";
        const choose = async (reveal) => {
          if (busy) return;
          busy = true;
          const current = turn;
          try {
            const result = await api("chat", {
              message: "Selected Mac item",
              macItem: {
                file: item.path,
                reveal,
                application: plan.applications,
              },
            });
            if (turn !== current || !row.isConnected) return;
            if (bridge && result.opened) {
              closeHud();
              showScreen("voice");
              await bridge.postMessage("corner");
            } else answer(result.message);
          } finally {
            busy = false;
          }
        };
        const open = button(item.name, () => choose(false));
        open.title = item.path;
        open.append(element("small", item.folder));
        row.append(
          open,
          button("Show in Finder", () => choose(true)),
        );
        $("review").append(row);
      }
      quickReply = plan.items?.length
        ? "Choose an item on screen, sir."
        : plan.message;
      if (quickTurn) await bridge.postMessage("reveal");
      else void say(quickReply, id, spoken);
      return;
    }
    if (suite) inboxSelection=plan.selection;
    if (plan.privateMessage) {
      clientTicket = plan.actionId ? undefined : plan.socialId;
      answer("Private Inbox");
      $("answer").textContent=plan.message;
      review(plan);
      if(plan.draftBody && plan.actionId){
        const editor=document.createElement("textarea");
        editor.value=plan.draftBody;
        editor.maxLength=1000;
        editor.rows=4;
        editor.setAttribute("aria-label","Edit message");
        editor.style.width="100%";
        const send=$("review").querySelector("button");
        editor.oninput=()=>{send.disabled=editor.value!==plan.draftBody};
        $("review").prepend(editor,button("Review edits",()=>{
          if(editor.value.trim())void ask(plan.draftPrefix+editor.value,false);
        }));
      }
      state("idle");
      quickReply = "Check the Jarvis screen, sir.";
      if (quickTurn) await bridge.postMessage("reveal");
      else if (!proposal) void say(quickReply, id, false);
      return;
    }
    if (bridge && plan.privateFile) {
      answer(plan.message);
      state("idle");
      quickReply = "The file is on screen, sir.";
      if (quickTurn) await bridge.postMessage("reveal");
      else void say(quickReply, id, false);
      return;
    }
    history.push(
      { role: "user", text },
      { role: "assistant", text: plan.message },
    );
    history = recentHistory(history);
    if (id === turn) state("idle");
    const display = !suite && bridge && (plan.calendar || answerBoard(text, plan));
    if (display) {
      boardQuestion = text;
      answer("");
      showScreen("focus", display);
      void say(display.summary || plan.message, id, spoken);
      return;
    }
    if (bridge && !activeBoard && !plan.actionId && !plan.projects?.length)
      showScreen("voice");
    answer(plan.message);
    if (spoken && Array.isArray(plan.projects)) {
      const heard = element("small", "Heard “" + text + "”");
      $("review").append(heard);
    }
    if (plan.projects?.length) projectWindow(plan.projects, plan.message);
    else {
      selectedProject = undefined;
      visibleProjects = [];
    }
    review(plan);
    if (
      !silent && bridge &&
      /(?:is open on your Mac, sir\.|^Opened .* (?:in Finder|on your Mac)\.$|^Revealed .* in Finder\.$)/.test(
        plan.message,
      )
    ) {
      closeHud();
      showScreen("voice");
      void bridge.postMessage("corner");
      return;
    }
    if (
      bridge &&
      !plan.actionId &&
      !plan.projects &&
      /can[’']t|unavailable|unable|couldn[’']t|can[ ]?not|no access|no permission|don[’']t have access/i.test(
        plan.message,
      )
    )
      offerMacTask(text);
    if (id === turn) {
      const canResume =
        !plan.actionId && !/say yes to make all three/i.test(plan.message);
      void say(plan.speech || plan.message, id, spoken && canResume);
    }
    refresh().catch(() => {
      $("taskError").textContent = "Couldn’t refresh work.";
    });
}
$("compose").onsubmit = (e) => {
  e.preventDefault();
  if (busy || !$("message").value.trim()) return;
  const text = $("message").value;
  $("message").value = "";
  void ask(text, false);
};
orb.onclick = () => {
  if (nativeActive) {
    endVoice("Voice ended.");
    return;
  }
  if (busy) return;
  if (recognition?.finish && document.body.dataset.state === "listening") {
    void recognition.finish();
    return;
  }
  if (
    conversation ||
    recognition ||
    document.body.dataset.state === "speaking"
  ) {
    stop();
    return;
  }
  stop();
  work(false);
  keyboard(false);
  if (!proposal && !$("reply").classList.contains("projects")) answer("");
  conversation = {};
  $("endVoice").hidden = false;
  listen();
};
function listen() {
  const Recognition = window.JarvisRecognition;
  if (!Recognition && navigator.mediaDevices?.getUserMedia) {
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      const mic = capture(
        audio,
        state,
        async (pcm) => {
          const result = await api("transcribe", pcm);
          if (recognition !== mic || document.hidden) return;
          recognition = null;
          heard(result.text);
        },
        (message) => {
          if (recognition !== mic) return;
          recognition = null;
          endVoice(message);
        },
        conversation,
      );
      recognition = mic;
      void mic.start();
    } catch {
      endVoice(
        "Microphone unavailable. Reload in Safari or use keyboard dictation.",
      );
    }
    return;
  }
  if (!Recognition) {
    endVoice(
      "Microphone unavailable. Open in Safari or use keyboard dictation.",
    );
    return;
  }
  try {
    const mic = (recognition = new Recognition());
    mic.lang = "en-AU";
    mic.continuous = false;
    mic.interimResults = false;
    mic.onresult = (e) => {
      if (recognition !== mic) return;
      const text = e.results[0][0].transcript;
      recognition = null;
      mic.stop?.();
      heard(text);
    };
    mic.onerror = (e) => {
      if (recognition !== mic) return;
      recognition = null;
      endVoice(
        e.error === "not-allowed"
          ? "Allow microphone access in Settings."
          : "Dictation failed. Check microphone and speech permissions.",
      );
    };
    mic.onend = () => {
      if (recognition === mic) {
        recognition = null;
        endVoice();
      }
    };
    state("listening", "Listening");
    mic.start();
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
      audio.resume().catch(() => {});
    } catch {}
  } catch {
    recognition = null;
    endVoice("Dictation failed. Check microphone and speech permissions.");
  }
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (bridge && $("queue").hidden && $("reply").hidden) {
      if (document.body.dataset.screen === "voice")
        void bridge.postMessage("corner");
      else showScreen("voice");
    }
    cancelMac(proposal?.actionId);
    stop();
    keyboard(false);
    work(false);
    answer("");
    selectedProject = undefined;
    visibleProjects = [];
    proposal = null;
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && token) tracker.resume();
  if (document.hidden && !quickTurn) stop();
  else if (today && !$("queue").contains(document.activeElement))
    refresh().catch(() => notice("Check your connection."));
});
window.addEventListener("pagehide", stop);
async function connect() {
  try {
    await session();
    tracker.resume();
    orb.disabled = false;
    $("messageJarvis").hidden = false;
    await refresh();
    checkReels();
    if (document.body.dataset.state !== "speaking") state("idle");
  } catch (e) {
    notice(e.message);
    $("retry").hidden = false;
  }
}
function cancelMac(id) {
  if (id?.startsWith("control:"))
    void api("cancel", { actionId: id }).catch(() => {});
}
function offerMacTask(text) {
  if(suite) return;
  if (!/^run on my mac:/i.test(text))
    $("review").append(
      button("Continue in a Mac window ↗", () =>
        ask("Run on my Mac: " + text, false),
      ),
    );
}
function closeHud() {
  stop();
  cancelMac(proposal?.actionId);
  proposal = null;
  selectedProject = undefined;
  visibleProjects = [];
  work(false);
  answer("");
}
function briefing() {
  if (!today || busy) return;
  closeHud();
  if (bridge) showScreen("voice");
  const tasks = today.tasks.filter((x) => !x.done);
  const speech = [
    morning() ? "Good morning, sir." : "Here’s your briefing, sir.",
    today.brief,
    today.inboxOnline
      ? today.messages.length + " open client texts."
      : "Client texts unavailable.",
    tasks.length
      ? tasks.length + " open tasks. First up, " + tasks[0].text
      : "No open tasks.",
    today.portfolio?.[0]?.next,
  ]
    .filter(Boolean)
    .join(" ");
  answer(speech);
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    void speak(speech, turn, false);
  } catch {}
}
function morningBrief() {
  const date = morning();
  if (
    quickTurn ||
    (bridge && document.body.dataset.screen !== "voice") ||
    compact ||
    !date ||
    !opened ||
    document.hidden ||
    busy ||
    proposal ||
    conversation ||
    !$("queue").hidden ||
    !$("reply").hidden ||
    localStorage.jarvisMorning === date
  )
    return;
  localStorage.jarvisMorning = date;
  if (bridge) {
    try {
      audio ??= new (window.AudioContext || window.webkitAudioContext)();
    } catch {}
    void ask("Show my daily brief", true);
  } else briefing();
}
async function syncHud() {
  if(suite) return;
  try {
    await refresh();
  } catch {
    notice("Can’t refresh. Check Tailscale.");
    $("retry").hidden = false;
  }
}
if (bridge) {
  if (!compact) updateHud = desktop({
    bridge,
    ask,
    orb,
    close: closeHud,
    projects: projectWindow,
    work,
    brief: () => ask("Show my daily brief", false),
    refresh: async () => {
      if (activeBoard?.topic === "calendar")
        return navigateCalendar(activeBoard.day, activeBoard.view);
      if (activeBoard?.topic === "daily") {
        try {
          const [record, local] = await Promise.all([
            api("daily", { refresh: true }),
            getAgenda(false),
          ]);
          if (activeBoard?.topic === "daily")
            showScreen("focus", dailyBoard(record, local));
        } catch {
          notice("Couldn’t refresh the daily brief.");
        }
        return;
      }
      if (["custom", "answer", "capabilities"].includes(activeBoard?.topic))
        return ask(boardQuestion, false);
      if (activeBoard?.topic === "next") agenda = await getAgenda(false);
      await syncHud();
    },
  });
  if (!compact) $("sync").before(mute);
  showScreen("voice");
  window.jarvisNativeState = (name) => {
    nativeActive = name !== "idle";
    if (conversation) return;
    $("endVoice").hidden = !nativeActive;
    state(
      name,
      { listening: "Listening…", thinking: "Thinking…", speaking: "Speaking…" }[
        name
      ] || "",
    );
  };
  window.jarvisPrepare = () => {
    nativeActive = false;
    if (busy) return;
    stop();
    if (!opened && !proposal) {
      void warmSnapshot();
      answer("");
      showScreen("voice");
    }
  };
  window.jarvisReveal = () => {
    opened = true;
  };
  window.jarvisCapture = async (clip) => {
    if (busy || quickTurn) return { message: "Finishing your last request…" };
    const epoch = nativeEpoch;
    quickTurn = true;
    quickResume = false;
    quickReply = "";
    try {
      if (!token) await session();
      const pcm = Uint8Array.from(atob(clip), (c) => c.charCodeAt(0));
      const { text } = await api("transcribe", pcm.buffer);
      if (epoch !== nativeEpoch) return {};
      if (!text?.trim()) return { message: "No speech detected" };
      if (stopPhrase(text)) {
        endVoice("Voice ended.");
        return { resume: false };
      }
      if (
        proposal &&
        /^(?:yes|confirm|go ahead|do it|cancel|no)[.!?]*$/i.test(text.trim())
      ) {
        return {
          expand: true,
          message: "Review the pending action on screen.",
        };
      }
      await ask(text, true);
      if (epoch !== nativeEpoch) return {};
      const message = quickReply || $("answer").textContent || "";
      const expand = !!(
        muted ||
        $("review").querySelector(".savedWork") ||
        opened ||
        activeBoard ||
        proposal ||
        document.body.dataset.screen === "overview" ||
        $("reply").classList.contains("projects") ||
        $("review").querySelector("button") ||
        message.length > 220
      );
      const resume =
        expand &&
        !proposal &&
        (quickResume ||
          (!quickReply && document.body.dataset.screen === "overview"));
      if (expand) await bridge.postMessage("reveal");
      else if (!opened) answer("");
      if (muted) return { expand, message, resume: false };
      if (!quickReply) return { expand, message, resume };
      if (!expand && !opened)
        await bridge.postMessage("caption:" + message.slice(0, 230));
      const summary = quickReply.slice(0, 550);
      const sound = await api("speech", { text: summary }).catch(() => null);
      if (!sound || muted) return { expand, message, resume };
      const bytes = new Uint8Array(await sound.arrayBuffer());
      let out = "";
      for (let i = 0; i < bytes.length; i += 8192)
        out += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { expand, message, resume, audio: btoa(out) };
    } catch (e) {
      return { message: e.message || "Couldn’t hear you. Try again." };
    } finally {
      quickTurn = false;
      quickReply = "";
    }
  };
  window.jarvisOpened = () => {
    if (!proposal && !quickTurn && !tracker.active) {
      closeHud();
      showScreen("voice");
    }
    opened = true;
    if (token) tracker.resume();
    checkReels();
    if (today) void syncHud();
    if (!compact) $("message").focus();
  };
  window.jarvisClosed = () => {
    nativeActive = false;
    nativeEpoch++;
    opened = false;
    reels.close();
    stop();
    $("message").blur();
  };
  setInterval(() => {
    if (opened && today && !document.hidden && $("queue").hidden && !busy)
      void syncHud();
  }, 120000);
}
const reels = reelWindow(api);
const reelButton = document.createElement("button");
reelButton.id = "openReelCalendar";
reelButton.textContent = "Reels";
reelButton.onclick = () => { closeHud(); void reels.show(); };
if(!suite) $(bridge && !compact ? "briefing" : "messageJarvis").before(reelButton);
function checkReels() {
  if(suite) return;
  if (opened && today && !busy && !proposal && !document.activeElement?.matches("input:focus:not(:placeholder-shown),textarea"))
    void reels.check();
}
setInterval(checkReels, 60000);
document.addEventListener("visibilitychange", checkReels);
$("retry").onclick = connect;
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("./sw.js").catch(() => {});
connect();
