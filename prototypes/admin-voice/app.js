import { createOrb } from "./orb.js";
const $ = (id) => document.getElementById(id),
  orb = createOrb($("orb"));
let accessToken = "",
  accessTokenAt = 0;
const apiBase =
  location.hostname === "localhost"
    ? location.origin
    : "https://moliveracervantes-k6xvkl2.tail4df70c.ts.net:8443";
async function apiFetch(url, options = {}) {
  if (!accessToken || Date.now() - accessTokenAt > 50 * 60 * 1000)
    throw Error("Reopen the voice assistant to refresh your admin sign-in.");
  return fetch(apiBase + url, {
    ...options,
    headers: { ...options.headers, Authorization: "Bearer " + accessToken },
  });
}
let token,
  data,
  active = false,
  busy = false,
  recognition,
  hearing = false,
  speaking = false,
  autoListen = false,
  sound = true,
  history = [],
  request,
  turn = 0,
  plan;
const embedOrigin = new URLSearchParams(location.search).get("parent");
const embedded =
  window.parent !== window &&
  new URLSearchParams(location.search).get("embed") === "1" &&
  [
    "https://mexicuts.au",
    "https://www.mexicuts.au",
    "https://mexicuts-booking.web.app",
    "https://mexicuts-booking.firebaseapp.com",
    location.origin,
  ].includes(embedOrigin);
const personal = embedded && embedOrigin === location.origin;
let selectedProject, hideProjects;
let audioContext,
  audioSource,
  audioPlayer,
  audioRequest,
  audioUrl,
  speechSequence = 0,
  lastReply = "";
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
function status(text, mode = "ready") {
  $("status").textContent = text;
  orb(mode);
}
function node(tag, text, cls) {
  const n = document.createElement(tag);
  n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function row(b, click) {
  const el = node(click ? "button" : "div", "", "booking-row");
  const text = node("div", "");
  text.append(
    node("strong", b.name),
    node(
      "small",
      `${b.timeSlot} · ${b.service || "Service not specified"}${b.price !== null ? " · $" + b.price : ""}`,
    ),
  );
  el.append(
    text,
    node(
      "span",
      b.paymentStatus === "paid" ? "PAID" : b.status.toUpperCase(),
      "badge " + b.status,
    ),
  );
  if (click)
    el.onclick = () =>
      send(`I mean ${b.name}, booking ${b.id}, at ${b.timeSlot}.`);
  return el;
}
async function load() {
  $("refresh").disabled = true;
  $("connection").textContent = "Reading live bookings…";
  try {
    if (!token) {
      const session = await apiFetch("/api/session").then((r) => r.json());
      token = session.csrf;
    }
    const r = await apiFetch("/api/bookings", {
      headers: { "X-Voice-Token": token },
    });
    data = await r.json();
    if (!r.ok) throw Error(data.error);
    const upcoming = data.bookings.filter(
      (b) =>
        b.timeSlot.slice(0, 10) >= data.today &&
        !["cancelled", "rejected"].includes(b.status),
    );
    $("connection").textContent =
      `Connected · ${upcoming.length} upcoming bookings · Brisbane time`;
    $("data-meta").textContent =
      `Read from MexiCuts · ${new Date(data.loadedAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })}`;
    $("home-list").replaceChildren(
      ...upcoming.slice(0, 12).map((b) => row(b, false)),
    );
    if (!upcoming.length)
      $("home-list").append(node("p", "No upcoming bookings.", "hint"));
    $("launch").disabled = false;
  } catch (e) {
    $("connection").textContent = e.message;
    $("launch").disabled = true;
  } finally {
    $("refresh").disabled = false;
  }
}
function unlockAudio() {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!audioContext || audioContext.state === "closed")
      audioContext = new AudioContext();
    const silent=audioContext.createBufferSource();
    silent.buffer=audioContext.createBuffer(1,1,22050);
    silent.connect(audioContext.destination);silent.start(0);
    audioContext.resume().catch(() => {});
  } catch {}
}
document.addEventListener("click", unlockAudio, {capture:true});
function stopSpeech() {
  speechSequence++;
  speaking = false;
  if (audioSource) {
    audioSource.onended = null;
    try {
      audioSource.stop();
    } catch {}
    audioSource = null;
  }
  audioRequest?.abort();
  audioRequest = null;
  if (audioPlayer) {
    audioPlayer.pause();
    audioPlayer.removeAttribute("src");
    audioPlayer.load();
    audioPlayer = null;
  }
  if (audioUrl) {
    URL.revokeObjectURL(audioUrl);
    audioUrl = null;
  }
  window.speechSynthesis?.cancel();
}
function stopMic() {
  autoListen = false;
  if (recognition) {
    recognition.abort();
  }
  hearing = false;
  $("mic-label").textContent = "Speak";
  $("mic").setAttribute("aria-pressed", "false");
}
async function speak(text) {
  stopSpeech();
  lastReply = text;
  if (hearing) recognition?.abort();
  hearing = false;
  const current = turn,
    sequence = speechSequence;
  if (!sound) {
    status("Ready");
    if (autoListen) startMic();
    return;
  }
  status("Preparing local voice", "thinking");
  audioRequest = new AbortController();
  try {
    const r = await apiFetch("/api/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Voice-Token": token },
      body: JSON.stringify({ text, personal }),
      signal: audioRequest.signal,
    });
    if (!r.ok) {
      const result = await r.json();
      throw Error(result.error);
    }
    const bytes = await r.arrayBuffer();
    if (!active || current !== turn || sequence !== speechSequence) return;
    if (!audioContext || audioContext.state !== "running")
      throw new DOMException(
        "Tap Voice on to enable audio.",
        "NotAllowedError",
      );
    const buffer = await audioContext.decodeAudioData(bytes);
    if (!active || current !== turn || sequence !== speechSequence) return;
    audioSource = audioContext.createBufferSource();
    audioSource.buffer = buffer;
    audioSource.connect(audioContext.destination);
    audioSource.onended = () => {
      if (active && current === turn && sequence === speechSequence) {
        speaking = false;
        status("Ready");
        if (autoListen) startMic();
      }
    };
    audioSource.start();
    speaking = true;
    status("Speaking", "speaking");
  } catch (e) {
    if (
      e.name === "AbortError" ||
      current !== turn ||
      sequence !== speechSequence
    )
      return;
    speaking = false;
    status("Reply ready");
    $("voice-help").textContent =
      e.name === "NotAllowedError"
        ? "Tap Voice on to play the local voice."
        : e.message;
    sound = false;
    $("sound").setAttribute("aria-pressed", "false");
    $("sound-label").textContent = "Voice on";
  }
}
function openKeyboard() {
  $("text-form").hidden = false;
  $("keyboard").setAttribute("aria-expanded", "true");
  $("message").focus();
}
function launch(listen = true) {
  document.body.classList.add("voice-active");
  $("voice").classList.remove("has-result");
  active = true;
  history = [];
  plan = null;
  turn++;
  $("home").hidden = true;
  $("voice").hidden = false;
  $("close").hidden = false;
  $("caption").textContent = "How can I help, Matias?";
  $("transcript").textContent = "";
  $("choices").replaceChildren();
  $("proposal").hidden = true;
  $("activity").hidden = true;
  $("suggestions").hidden = false;
  const pending = data.bookings.filter(b => b.status === "pending" && b.timeSlot.slice(0, 10) >= data.today);
  status(pending.length ? pending.length + " pending · Brisbane time" : "Ready · Brisbane time");
  $("mic").focus();
  if (Recognition && listen) {
    autoListen = true;
    startMic();
  } else if (!Recognition) {
    $("voice-help").textContent =
      "Voice input is unavailable in this browser. Use the keyboard, or open in Chrome.";
    openKeyboard();
  }
}
function end() {
  hideProjects?.();
  selectedProject = undefined;
  if (embedded)
    window.parent.postMessage({ type: "mexicuts-voice-close" }, embedOrigin);
  document.body.classList.remove("voice-active");
  active = false;
  turn++;
  request?.abort();
  request = null;
  busy = false;
  stopMic();
  stopSpeech();
  $("voice").hidden = true;
  $("home").hidden = false;
  $("close").hidden = true;
  $("launch").focus();
}
function startMic() {
  if (!active || busy || hearing) return;
  if (!Recognition) {
    openKeyboard();
    return;
  }
  stopSpeech();
  recognition = new Recognition();
  recognition.lang = "en-AU";
  recognition.interimResults = true;
  recognition.continuous = false;
  let submitted = false,
    failed = false;
  recognition.onstart = () => {
    hearing = true;
    status("Listening", "listening");
    $("mic-label").textContent = "Mute";
    $("mic").setAttribute("aria-pressed", "true");
    $("voice-help").textContent =
      "Speak naturally. You can interrupt a reply by tapping Speak.";
  };
  recognition.onresult = (e) => {
    if (!active || submitted) return;
    const text = Array.from(e.results)
      .map((r) => r[0].transcript)
      .join(" ");
    $("transcript").textContent = "“" + text + "”";
    if (e.results[e.results.length - 1].isFinal) {
      submitted = true;
      recognition.stop();
      send(text);
    }
  };
  recognition.onerror = (e) => {
    if (e.error === "aborted") return;
    failed = true;
    autoListen = false;
    status("Microphone paused");
    $("voice-help").textContent =
      e.error === "not-allowed"
        ? "Microphone access was denied. Enable it in browser settings, or type below."
        : e.error === "no-speech"
          ? "No speech heard. Tap Speak to try again."
          : "Voice input could not connect. Try again, or type below.";
    openKeyboard();
  };
  recognition.onend = () => {
    hearing = false;
    $("mic-label").textContent = "Speak";
    $("mic").setAttribute("aria-pressed", "false");
    if (!submitted && !failed && active && !busy && !speaking) status("Ready");
  };
  try {
    recognition.start();
  } catch {
    autoListen = false;
    openKeyboard();
    status("Use the keyboard");
  }
}
function progress(text) {
  $("activity").hidden = false;
  $("steps").append(node("li", text));
}
function render(p) {
  $("voice").classList.add("has-result");
  plan = p;
  $("caption").textContent = p.message;
  $("choices").replaceChildren(
    ...p.bookings.map((b) => row(b, p.kind === "clarify")),
  );
  $("proposal").hidden = true;
  if (["cash", "accept", "create"].includes(p.kind)) {
    const box = $("proposal");
    box.hidden = false;
    box.replaceChildren(node("span", "CONFIRM LIVE CHANGE", "eyebrow"));
    const desc =
      p.kind === "cash"
        ? `Mark ${p.bookings.map((b) => b.name).join(", ")} as paid in cash.`
        : p.kind === "accept"
          ? `Accept ${p.bookings.length} pending booking${p.bookings.length === 1 ? "" : "s"}.`
          : `Create ${p.appointment.service} for ${p.appointment.name} (${p.appointment.phone}), ${p.appointment.date} ${p.appointment.time}, $${p.appointment.price}.`;
    box.append(
      node("p", desc),
      node("p", "This will update your real bookings.", "hint"),
    );
    const confirm = node("button", "Confirm and save", "primary");
    confirm.onclick = () => {
      unlockAudio();
      confirmAction();
    };
    const cancel = node("button", "Cancel");
    cancel.onclick = cancelAction;
    box.append(confirm, cancel);
  }
  if (p.kind === "answer") {
    $("suggestions").hidden = false;
    for (const draft of p.drafts || []) {
      const card = node("section", "", "draft");
      const copy = node("button", "Copy message");
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(draft.text);
          copy.textContent = "Copied";
        } catch {
          copy.textContent = "Select the text to copy";
        }
      };
      card.append(node("strong", "Unsent draft"), node("p", draft.text), copy);
      $("choices").append(card);
    }
  }
  speak(p.message);
}
function cancelAction() {
  plan = null;
  $("proposal").hidden = true;
  $("choices").replaceChildren();
  $("caption").textContent = "Change cancelled. Nothing changed.";
  history.push({
    role: "assistant",
    text: "Change cancelled. Nothing changed.",
  });
  speak($("caption").textContent);
}
async function confirmAction() {
  if (!plan?.actionId || busy) return;
  const actionId = plan.actionId,
    current = turn;
  busy = true;
  stopSpeech();
  if (hearing) recognition?.abort();
  hearing = false;
  $("proposal")
    .querySelectorAll("button")
    .forEach((b) => (b.disabled = true));
  status("Saving", "thinking");
  progress("Rechecking the booking and saving…");
  try {
    const r = await apiFetch("/api/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Voice-Token": token },
      body: JSON.stringify({ actionId, confirmed: true }),
    });
    const result = await r.json();
    if (!r.ok) throw Error(result.error);
    plan = null;
    if (embedded)
      window.parent.postMessage(
        {
          type: "mexicuts-voice-saved",
          bookingIds: result.bookings.map((b) => b.id),
        },
        embedOrigin,
      );
    if (!active || current !== turn) return;
    $("choices").replaceChildren(...result.bookings.map((b) => row(b, false)));
    $("proposal").replaceChildren(
      node("span", "SAVED", "eyebrow"),
      node("p", result.warning || "Your live bookings have been updated."),
    );
    $("caption").textContent = result.message;
    progress("Saved successfully.");
    history.push({ role: "assistant", text: result.message });

    speak(result.message + (result.warning ? " " + result.warning : ""));
  } catch (e) {
    if (active && current === turn) {
      $("caption").textContent = e.message;
      progress(
        "Check the result before trying again. Retrying this confirmation cannot duplicate it.",
      );
      status("Needs attention");
      $("proposal")
        .querySelectorAll("button")
        .forEach((b) => (b.disabled = false));
    }
  } finally {
    if (current === turn) busy = false;
  }
}
async function send(text) {
  text = text.trim();
  if (!text || busy || !active) return;
  if (
    plan &&
    ["cash", "accept", "create"].includes(plan.kind) &&
    /^(yes|confirm|save|go ahead|do it|confirm and save)[.! ]*$/i.test(text)
  ) {
    confirmAction();
    return;
  }
  if (plan && /^(no|cancel|never mind)[.! ]*$/i.test(text)) {
    cancelAction();
    return;
  }
  plan = null;
  busy = true;
  turn++;
  $("voice").classList.add("has-result");
  document.querySelector(".voice-stage").scrollTop = 0;
  const current = turn;
  stopSpeech();
  if (recognition) recognition.abort();
  hearing = false;
  $("message").value = "";
  $("transcript").textContent = "“" + text + "”";
  $("caption").textContent = "One moment.";
  $("choices").replaceChildren();
  $("proposal").hidden = true;
  $("suggestions").hidden = true;
  $("steps").replaceChildren();
  status("Working", "thinking");
  $("text-form").querySelector("button").disabled = true;
  request = new AbortController();
  try {
    const r = await apiFetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Voice-Token": token },
      body: JSON.stringify({ message: text, history, personal, project: selectedProject }),
      signal: request.signal,
    });
    if (!r.ok) {
      const e = await r.json();
      throw Error(e.error);
    }
    const reader = r.body.getReader(),
      decoder = new TextDecoder();
    let buffer = "",
      result;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let i;
      while ((i = buffer.indexOf("\n")) >= 0) {
        const event = JSON.parse(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
        if (current !== turn) return;
        if (event.type === "progress") progress(event.text);
        if (event.type === "error") throw Error(event.error);
        if (event.type === "result") result = event.plan;
      }
    }
    if (!result) throw Error("The helper disconnected. Please try again.");
    if (current !== turn) return;
    history.push(
      { role: "user", text },
      {
        role: "assistant",
        text:
          result.message +
          " " +
          JSON.stringify({
            kind: result.kind,
            bookingIds: result.bookingIds,
            appointment: result.appointment,
          }),
      },
    );
    history = history.slice(-12);
    busy = false;
    hideProjects?.();
    selectedProject = undefined;
    render(result);
    if (personal && result.projects?.length) {
      const { openProjects } = await import("./jarvis/project-window.js");
      if (!active || current !== turn) return;
      hideProjects = openProjects(result.projects, {
        select: id => { selectedProject = id; },
        ask: send,
        talk: () => { if (!hearing) $("mic").click(); },
        stop: stopSpeech,
      });
    }
  } catch (e) {
    if (current !== turn) return;
    if (e.name !== "AbortError") {
      $("caption").textContent = e.message;
      status("Please try again");
      progress("Request stopped. No live changes made.");
    }
  } finally {
    if (current === turn) {
      busy = false;
      request = null;
      $("text-form").querySelector("button").disabled = false;
    }
  }
}
$("launch").onclick = launch;
$("refresh").onclick = load;
$("end").onclick = end;
$("close").onclick = end;
$("keyboard").onclick = () => {
  if ($("text-form").hidden) openKeyboard();
  else {
    $("text-form").hidden = true;
    $("keyboard").setAttribute("aria-expanded", "false");
  }
};
$("mic").onclick = () => {
  unlockAudio();
  if (hearing) {
    stopMic();
    status("Microphone paused");
  } else {
    autoListen = true;
    startMic();
  }
};
$("sound").onclick = () => {
  unlockAudio();
  sound = !sound;
  $("sound").setAttribute("aria-pressed", String(sound));
  $("sound-label").textContent = sound ? "Voice on" : "Voice off";
  if (!sound) {
    stopSpeech();
    status("Ready");
  } else if (lastReply && active) speak(lastReply);
};
$("text-form").onsubmit = (e) => {
  unlockAudio();
  e.preventDefault();
  send($("message").value);
};
document.querySelectorAll("[data-prompt]").forEach(
  (b) =>
    (b.onclick = () => {
      unlockAudio();
      send(b.dataset.prompt);
    }),
);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && active) end();
});
window.addEventListener("pagehide", () => {
  request?.abort();
  stopMic();
  stopSpeech();
});
window.addEventListener("message", async (event) => {
  if (
    !embedded ||
    event.source !== window.parent ||
    event.origin !== embedOrigin
  )
    return;
  if (
    ["mexicuts-voice-open", "mexicuts-voice-token"].includes(
      event.data?.type,
    ) &&
    typeof event.data.idToken === "string"
  ) {
    if (personal && event.data.type === "mexicuts-voice-open")
      selectedProject = event.data.project;
    accessToken = event.data.idToken;
    accessTokenAt = Date.now();
    if (event.data.type === "mexicuts-voice-open") {
      await load();
      if (!$("launch").disabled) {
        launch(false);
        window.parent.postMessage(
          { type: "mexicuts-voice-connected" },
          embedOrigin,
        );
      } else
        window.parent.postMessage(
          {
            type: "mexicuts-voice-error",
            message: $("connection").textContent,
          },
          embedOrigin,
        );
    }
  }
});
if (embedded) {
  $("home").hidden = true;
  document.querySelector(".local").textContent = "LIVE ADMIN";
  window.parent.postMessage({ type: "mexicuts-voice-ready" }, embedOrigin);
} else {
  $("connection").textContent =
    "Open the voice assistant from MexiCuts Admin to sign in.";
  $("launch").disabled = true;
}
