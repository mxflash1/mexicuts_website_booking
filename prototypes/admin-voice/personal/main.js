import { openProjects } from "./project-window.js";
let selectedProject, hideProjects;
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.2/firebase-app.js";
import {
  initializeAuth,
  browserLocalPersistence,
  onIdTokenChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/9.22.2/firebase-auth.js";
const $ = (id) => document.getElementById(id);
const notice = (text) => ($("notice").textContent = text);
let auth,
  user,
  token,
  frame,
  today,
  registration,
  player,
  loading = false;
function element(tag, text) {
  const n = document.createElement(tag);
  n.textContent = text;
  return n;
}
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
    if (b.closest("article"))
      b.closest("article").querySelector("output").textContent = e.message;
  } finally {
    b.disabled = false;
  }
}
async function api(action, body = {}) {
  const idToken = await user.getIdToken();
  const response = await fetch(
    action === "speech" ? "/api/speech" : "/api/personal/" + action,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Voice-Token": token,
        Authorization: "Bearer " + idToken,
      },
      body: JSON.stringify(body),
    },
  );
  if (response.status === 403 && action !== "today") {
    await session();
    throw Error("Session refreshed. Please retry.");
  }
  if (!response.ok)
    throw Error((await response.json()).error || "Connection failed.");
  return action === "speech" ? response.blob() : response.json();
}
async function session() {
  token = (await (await fetch("/api/session")).json()).csrf;
}
function message(m) {
  const a = element("article", "");
  a.append(
    element("strong", m.from),
    element("p", m.body),
    element(
      "small",
      new Date(m.date).toLocaleString("en-AU", {
        timeZone: "Australia/Brisbane",
      }) + " Brisbane",
    ),
  );
  const output = element("output", "");
  const dismiss = button("Dismiss", async () => {
    await api("dismiss", { id: m.id });
    await refresh();
  });
  if (m.blocked) {
    a.append(
      element("p", "Messaging preference received. Replies disabled."),
      dismiss,
      output,
    );
    return a;
  }
  const text = element("textarea", "");
  text.maxLength = 1000;
  text.placeholder = "Type a reply or tell Jarvis what to say…";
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
  const Recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  if (Recognition) {
    const dict = button("Dictate", () => {
      const rec = new Recognition();
      rec.lang = "en-AU";
      rec.onresult = (e) => {
        text.value = e.results[0][0].transcript;
        output.textContent = "Edit, draft or send.";
      };
      rec.onerror = () =>
        (output.textContent = "Use the keyboard microphone to dictate.");
      rec.start();
      output.textContent = "Listening…";
    });
    nav.append(dict);
  }
  nav.append(draft, send, dismiss);
  a.append(element("p", "What should I say?"), text, nav, output);
  return a;
}
async function refresh() {
  if (loading) return;
  loading = true;
  const current = user;
  try {
    const data = await api("today");
    if (!current || current !== user) return;
    today = data;
    $("login").hidden = true;
    $("desk").hidden = false;
    const fmt = (opts) =>
      new Intl.DateTimeFormat("en-AU", {
        ...opts,
        timeZone: "Australia/Brisbane",
      }).format(new Date());
    const hour = +fmt({ hour: "numeric", hourCycle: "h23" });
    $("hello").textContent =
      "Good " +
      (hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening") +
      ", Matias.";
    $("date").textContent =
      fmt({ weekday: "long", day: "numeric", month: "long" }) + " · Brisbane";
    for (const [id, val] of Object.entries({
      brief: data.brief,
      gap: data.gap,
      lead: data.opportunity,
    }))
      $(id).textContent = val || "";
    $("count").textContent = data.messages.length || "";
    const edits = new Map(
      [...document.querySelectorAll("textarea")].map((t) => [
        t.dataset.id,
        t.value,
      ]),
    );
    $("inbox").replaceChildren(
      ...data.messages.map((m) => {
        const a = message(m),
          t = a.querySelector("textarea");
        if (t) {
          t.dataset.id = m.id;
          t.value = edits.get(m.id) || "";
        }
        return a;
      }),
    );
    if (!data.messages.length)
      $("inbox").textContent = data.inboxOnline
        ? "No open texts in recent shop messages."
        : "SMS inbox unavailable. Try refreshing.";
    $("work").replaceChildren(
      ...data.projects.map((p, i) => {
        const d = element("details", "");
        const s = element("summary", p.title);
        s.append(element("small", p.date));
        d.append(s, element("p", p.summary));
        d.open = i === 0;
        return d;
      }),
    );
    $("prefs").textContent = data.paused
      ? "App alerts and calls paused."
      : data.alerts
        ? "8 am Brisbane briefing. Push or SMS for new texts. Calls only for urgent messages near a confirmed appointment."
        : "8 am Brisbane briefing. Push alerts available.";
    if (await registration?.pushManager?.getSubscription())
      $("alerts").textContent = "Use SMS instead";
    $("pause").textContent = data.paused ? "Resume alerts" : "Pause alerts";
    notice("");
  } finally {
    loading = false;
  }
}
$("pause").onclick = () =>
  run($("pause"), async () => {
    await api("pause", { paused: !today.paused });
    await refresh();
  });
$("refresh").onclick = () => run($("refresh"), refresh);
$("alerts").onclick = () =>
  run($("alerts"), async () => {
    if (!registration || !window.PushManager) {
      $("pushNote").textContent =
        "Add Jarvis to your Home Screen in Safari and open it from there.";
      return;
    }
    const existing = await registration.pushManager.getSubscription();
    if (existing && $("alerts").textContent === "Use SMS instead") {
      await api("unsubscribe", { endpoint: existing.endpoint });
      await existing.unsubscribe();
      $("alerts").textContent = "Enable push alerts";
      $("pushNote").textContent =
        "Push off on this device. SMS is used when no push devices remain.";
      return;
    }
    if ((await Notification.requestPermission()) !== "granted") {
      $("pushNote").textContent = "Allow notifications in device settings.";
      return;
    }
    const key = Uint8Array.from(
      atob(today.key.replace(/-/g, "+").replace(/_/g, "/")),
      (c) => c.charCodeAt(0),
    );
    const sub =
      (await registration.pushManager.getSubscription()) ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      }));
    await api("subscribe", { subscription: sub.toJSON() });
    $("alerts").textContent = "Use SMS instead";
    $("pushNote").textContent =
      "Push replaces text alerts. Approve replies in Jarvis.";
  });
$("ask").onsubmit = (e) => {
  e.preventDefault();
  run($("ask").querySelector("button"), async () => {
    $("answer").textContent = "Checking your projects…";
    try {
      const current = user;
      const result = await api("ask", { text: $("question").value, project: selectedProject });
      if (!user || user !== current) return;
      $("answer").textContent = result.text;
      selectedProject = undefined;
      if (result.projects?.length) {
        hideProjects = openProjects(result.projects, {
          select: id => { selectedProject = id; },
          ask: text => { $("question").value = text; $("ask").requestSubmit(); },
          talk: () => $("talk").click(),
          stop,
        });
      }
    } catch (e) {
      $("answer").textContent = e.message;
    }
  });
};
function stop() {
  window.speechSynthesis?.cancel();
  if (player) {
    player.pause();
    URL.revokeObjectURL(player.src);
    player = null;
  }
  $("listen").textContent = "Read briefing";
}
$("listen").onclick = () =>
  run($("listen"), async () => {
    if (player || window.speechSynthesis?.speaking) {
      stop();
      return;
    }
    const text = [
      today.brief,
      today.gap,
      today.opportunity,
      ...today.projects.slice(0, 2).map((p) => p.title + ". " + p.summary),
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 2300);
    const blob = await api("speech", { text, personal: true });
    player = new Audio(URL.createObjectURL(blob));
    player.onended = stop;
    $("listen").textContent = "Stop reading";
    try {
      await player.play();
    } catch {
      stop();
      notice("Local voice unavailable. Your briefing is on screen.");
    }
  });
$("talk").onclick = () => {
  stop();
  frame = document.createElement("iframe");
  frame.title = "Talk to Jarvis";
  frame.allow = "microphone; autoplay";
  frame.src = "/?embed=1&parent=" + encodeURIComponent(location.origin);
  $("voice").append(frame);
  $("voice").showModal();
};
function close() {
  frame?.remove();
  frame = null;
  $("voice").close();
}
$("close").onclick = close;
$("voice").oncancel = close;
window.addEventListener("message", async (e) => {
  if (
    !frame ||
    e.origin !== location.origin ||
    e.source !== frame.contentWindow ||
    !user
  )
    return;
  if (e.data?.type === "mexicuts-voice-ready")
    frame.contentWindow.postMessage(
      { type: "mexicuts-voice-open", idToken: await user.getIdToken(), project: selectedProject },
      location.origin,
    );
  if (
    e.data?.type === "mexicuts-voice-close" ||
    e.data?.type === "mexicuts-voice-error"
  ) {
    close();
    await refresh();
  }
});
$("out").onclick = async () => {
  try {
    const sub = await registration?.pushManager.getSubscription();
    if (sub) {
      await api("unsubscribe", { endpoint: sub.endpoint });
      await sub.unsubscribe();
    }
  } finally {
    await signOut(auth);
    location.reload();
  }
};
$("signin").onsubmit = (e) => {
  e.preventDefault();
  run($("signin").querySelector("button"), async () => {
    notice("Signing in…");
    try {
      await signInWithEmailAndPassword(
        auth,
        $("phone").value.replace(/\D/g, "") + "@mexicuts.local",
        $("password").value,
      );
    } catch {
      notice("Check your MexiCuts admin number and password.");
    } finally {
      $("password").value = "";
    }
  });
};
try {
  const cfg = await (await fetch("config.json")).json();
  auth = initializeAuth(initializeApp(cfg), {
    persistence: browserLocalPersistence,
  });
  await session();
  $("signin").querySelector("button").disabled = false;
  onIdTokenChanged(auth, async (u) => {
    user = u;
    $("out").hidden = !u;
    if (!u) {
      close();
      stop();
      hideProjects?.();
      selectedProject = undefined;
      today = null;
      $("inbox").replaceChildren();
      $("work").replaceChildren();
      $("answer").textContent = "";
      $("desk").hidden = true;
      $("login").hidden = false;
      notice("");
      return;
    }
    notice("Checking your day…");
    try {
      await refresh();
      if (frame)
        frame.contentWindow.postMessage(
          { type: "mexicuts-voice-token", idToken: await u.getIdToken() },
          location.origin,
        );
    } catch (e) {
      notice(e.message);
    }
  });
  if ("serviceWorker" in navigator)
    navigator.serviceWorker
      .register("./sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then((r) => (registration = r))
      .catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (
      user &&
      !document.hidden &&
      !frame &&
      !document.querySelector("article:focus-within")
    )
      refresh().catch((e) => notice(e.message));
  });
} catch {
  notice("Check your Tailscale connection and reload Jarvis.");
}
