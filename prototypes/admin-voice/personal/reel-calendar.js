const zone = "Australia/Brisbane";
const fmt = (d, options) => new Date(d).toLocaleString("en-AU", {timeZone:zone,...options});
const localDay = d => new Date(+new Date(d) + 36000000).toISOString().slice(0,10);
const esc = x => String(x ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;")
  .replaceAll(">","&gt;").replaceAll('"',"&quot;");
const stamp = d => Number.isFinite(Date.parse(d)) ?
  fmt(d,{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit"}) : "unknown";
const shiftMonth = (month, n) => {
  const d = new Date(month + "-01T00:00Z");
  d.setUTCMonth(d.getUTCMonth()+n);
  return d.toISOString().slice(0,7);
};
// Keep questions about the automation separate from calendar and post actions.
export function reelStatusRequest(text, history = []) {
  const q = text.toLowerCase().replace(/[’']/g,"").replace(/[^a-z0-9]+/g," ").trim()
    .replace(/^(?:hey )?jarvis /,"").replace(/^(?:(?:can|could|would) you )?(?:please )?/,"");
  const topic = /\b(?:(?:monday|weekly) reels? (?:maker|automation|generator|preparation|drafts?)|reels? maker|(?:reels?|reel drafts) every monday|(?:weekly|monday) (?:private )?reel draft preparation)\b/i;
  if (/\b(?:publish|delete|reject|approve|reschedule|edit|cancel|disable|stop|turn off|turn it off|change|rewrite|build|fix|create|make a)\b/.test(q)) return false;
  if (topic.test(q))
    return /\b(?:on|off|active|activated|activate|activation|enable|enabled|installed|install|installation|deploy|start|starts|run|will|running|status|check|verify|confirm|working|live|ready|scheduled|automatically|set up|turned on|review)\b/.test(q)
      || /^(?:the )?monday reels? maker$/.test(q);
  const previous = history.slice(-2).map(m => m.text).join(" ");
  if (!topic.test(previous) && !/\b(?:monday|weekly)\b.{0,50}\breels?\b/i.test(previous)) return false;
  return /^(?:(?:please )?(?:check|verify|confirm|try|look|double check|check it|check that|check the status)(?: it| that| again| now| please)*|(?:open|show|pull up)(?: me)? (?:the )?(?:installation |install )?review|(?:turn|switch) (?:it|that) on|(?:activate|install|enable|start|review|deploy) (?:it|that|this)|(?:is|was|did|will|has) (?:it|that|this) (?:on|active|activated|enabled|installed|running|working|scheduled|live|confirmed|work|run|start|been activated)(?: yet| now| again| automatically)*|are you sure|what about now|do it)(?: please| now)?$/.test(q);
}

export function reelRequest(text) {
  return /\breels?\b/i.test(text) && /\b(calendar|schedule|scheduled|review|previews?|when)\b/i.test(text)
    && !/\b(build|make|change|cancel|reject|approve|accept|publish|reschedule|delete)\b/i.test(text)
    && /^(?:(?:hey )?jarvis[, ]+)?(?:(?:can|could|would) you )?(?:please )?(?:show|open|display|pull up|review|when|what|my |reels? |weekly )/i.test(text);
}

export function monthHTML(schedule, month, drafts = []) {
  const first = month + "-01";
  const posts = (schedule?.posts || []).filter(p => localDay(p.when).startsWith(month) &&
    (p.kind === "trial" || p.providers.some(([net]) => net === "instagram")))
    .sort((a,b) => Date.parse(a.when)-Date.parse(b.when));
  const count = new Date(shiftMonth(month,1)+"-01T00:00Z" ).getTime();
  const cells = Array((new Date(first).getUTCDay()+6)%7).fill("<span></span>");
  const agenda = [];
  for(let d = Date.parse(first); d < count; d += 86400000) {
    const key = localDay(d), rows = posts.filter(p => localDay(p.when) === key);
    const draft = drafts.find(x => x.slot === key);
    const label = fmt(d,{weekday:"short",day:"numeric",month:"short"});
    const number = Number(key.slice(-2));
    cells.push(rows.length || draft ?
      '<a href="#slot-'+key+'" aria-label="'+esc(label)+'">'+number+
      (rows.length ? '<small>'+rows.length+' Studio</small>' : '<small>Review</small>')+'</a>' :
      '<span>'+number+'</span>');
    if (rows.length || draft) agenda.push('<section id="slot-'+key+'"><strong>'+label+'</strong>'+
      rows.map(p => '<div><time>'+fmt(p.when,{hour:"numeric",minute:"2-digit"})+'</time> '+
        esc(p.title || "Untitled Reel")+'<small>'+esc(p.kind || "unknown")+' · '+esc(p.status || "unknown")+
        ' · '+esc(p.providers.map(x => x.join(" ")).join(" / ") || "provider unknown")+'</small></div>').join("")+
      (draft ? '<div>10:00 am · '+esc(draft.title || "Weekly Trial Reel")+'<small>Review workflow · '+esc(draft.state)+'</small></div>' : '')+'</section>');
  }
  return '<h2>'+fmt(first,{month:"long",year:"numeric"})+'</h2>'+
    (schedule ? '<p class="'+(schedule.importStale ? 'stale' : '')+'">Metricool import '+stamp(schedule.syncedAt)+
      (schedule.importStale ? ' · Stale or missing. Studio receipts retained.' : '')+'</p><p>Studio checked '+stamp(schedule.checkedAt)+
      ' · Pending does not confirm publication.</p>' : '<p class="stale">Studio unavailable. Schedule unknown.</p>')+
    '<div class="dates">'+["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(x=>'<b>'+x+'</b>').join("")+
    cells.join("")+'</div><div class="receipts">'+agenda.join("")+
    (!posts.length && schedule ? '<p>No Instagram entries in this snapshot for this month.</p>' : '')+'</div>';
}

export function reelWindow(api) {
  const panel = document.createElement("dialog");
  panel.className = "reels";
  panel.setAttribute("aria-label","MexiCuts Reel calendar");
  document.body.append(panel);
  let month, epoch = 0, seen = "", polling = false, waiting = false;
  const urls = [];
  function release() {
    epoch++;
    waiting = false;
    for (const url of urls.splice(0)) URL.revokeObjectURL(url);
    panel.replaceChildren();
  }
  panel.onclose = release;
  function button(label, run) {
    const el = document.createElement("button");
    el.textContent = label;
    el.onclick = async () => {
      el.disabled = true;
      try { await run(); }
      catch (e) {
        const output = panel.querySelector("output");
        if (output) {
          output.textContent = e.message;
          output.scrollIntoView({block:"center"});
        }
      }
      finally { el.disabled = false; }
    };
    return el;
  }
  const signature = rows => rows.filter(x => !x.missed && ["review","blocked","cancelled"].includes(x.state))
    .map(x=>x.id+x.state).join(",");
  async function show(target = localDay(Date.now()).slice(0,7), message = "", focusReview = false) {
    release();
    const generation = epoch;
    month = target;
    panel.innerHTML = '<nav><b>JARVIS / MEXICUTS</b></nav><output role="status">Reading Studio…</output>'+
      '<h1>Reel calendar</h1><p>Australia/Brisbane · Instagram</p><div class="calendar"></div><div class="weekly"></div>';
    if (!panel.open) panel.showModal();
    const nav = panel.querySelector("nav"), status = panel.querySelector("output");
    nav.append(button("Previous",()=>show(shiftMonth(month,-1))),button("Next",()=>show(shiftMonth(month,1))),
      button("Refresh",()=>show(month)),button("Close",()=>panel.close()));
    let data;
    try { data = await api("reels",{action:"list"}); }
    catch(e) { status.textContent = e.message; return; }
    if (generation !== epoch) return;
    const {schedule,review} = data;
    const rows = review?.drafts || [];
    seen = signature(rows);
    waiting = rows.some(x=>!x.missed && ["running","queued"].includes(x.state));
    status.textContent = message;
    panel.querySelector(".calendar").innerHTML = monthHTML(schedule,month,rows);
    panel.querySelectorAll(".dates a").forEach(a => a.onclick = e => {
      e.preventDefault();
      panel.querySelector(a.hash)?.scrollIntoView({block:"center"});
    });
    const board = panel.querySelector(".weekly");
    board.innerHTML = '<h2>Weekly review</h2><p>' + (!review ? "Private worker unavailable." :
      (review.enabled ? "Monday preparation enabled" : "Monday preparation off") +
      " · 5 am from 11 Jan 2027 · Mon, Wed, Fri at 10 am · Trial only · Automatic sharing off") + '</p>';
    const grid = document.createElement("div");
    grid.className = "drafts";
    board.append(grid);
    // Only fetch the current slate. Historical receipts remain in the month view.
    for (const row of rows.filter(x=>review.slots.includes(x.slot))) {
      const card = document.createElement("article");
      grid.append(card);
      card.innerHTML = '<strong>'+fmt(row.slot,{weekday:"long",day:"numeric",month:"short"})+
        ' · 10 am</strong><small>v'+esc(row.version)+' · '+esc(row.state)+
        (row.missed && !["requested","check Studio"].includes(row.state) ? " · Slot missed or too close" : "")+
        '</small><h3>'+esc(row.title || "Private draft")+'</h3>';
      const send = (action, feedback) => api("reels",{action,id:row.id,token:row.token,feedback});
      const act = async (action, feedback) => {
        await send(action,feedback);
        if (generation === epoch) await show(month,"",true);
      };
      if (!row.videoId) {
        if (!row.missed && ["blocked","cancelled"].includes(row.state))
          card.append(button("Retry render",()=>act("retry")));
        continue;
      }
      const player = document.createElement("video");
      player.controls = player.playsInline = true;
      const copy = document.createElement("p");
      copy.textContent = row.caption;
      card.append(player,copy);
      const info = document.createElement("small");
      info.textContent = "My Edits · "+row.studioId;
      card.append(info);
      const accept = button("Accept privately",()=>act("accept"));
      accept.disabled = true;
      api("review-video",{id:row.videoId}).then(async blob=>{
        const bytes = await crypto.subtle.digest("SHA-256",await blob.arrayBuffer());
        if (generation !== epoch) return;
        if (Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("") !== row.hash)
          throw Error("Preview changed.");
        const url = URL.createObjectURL(blob);
        urls.push(url);
        player.onloadeddata = () => { accept.disabled = false; };
        player.onerror = () => { info.textContent = "Playback failed. Refresh to retry."; };
        player.src = url;
      }).catch(()=>{info.textContent = "Preview unavailable. Refresh to retry.";});
      if (row.missed || !["review","accepted"].includes(row.state)) continue;
      if (row.state === "review") card.append(accept);
      card.append(button("Reject",()=>act("reject")));
      const input = document.createElement("textarea");
      input.placeholder = "What should change?";
      input.maxLength = 1500;
      card.append(input,button("Request changes",()=>act("change",input.value)));
      if (row.state !== "accepted") continue;
      if (!review.trialVerified) {
        info.textContent += " · Verify Trial settings in Studio before scheduling.";
        continue;
      }
      card.append(button("Review scheduling",async ()=>{
        const plan = await send("preview");
        const confirmation = document.createElement("section");
        confirmation.textContent = plan.message;
        confirmation.append(button(plan.confirmLabel,async ()=>{
          const result = await api("apply",{actionId:plan.actionId,confirmed:true});
          await show(month,result.message);
        }), button("Cancel",async ()=>{
          await api("cancel",{actionId:plan.actionId});
          confirmation.hidden = true;
        }));
        card.append(confirmation);
      }));
    }
    if (review?.enabled) for (const slot of review.slots) if (!rows.some(x=>x.slot===slot) &&
      !schedule?.posts.some(p=>Date.parse(p.when)===Date.parse(slot+"T00:00Z")) &&
      Date.parse(slot+"T00:00Z") < Date.now()+300000) {
      const p = document.createElement("p");
      p.textContent = slot+" · Slot passed without a weekly draft. No automatic rollover.";
      board.append(p);
    }
    if (focusReview && !message) board.scrollIntoView({block:"start"});
    else panel.scrollTop = 0;
  }
  async function check() {
    if (polling || (panel.open && !waiting) || document.hidden) return;
    const generation = epoch;
    polling = true;
    try {
      const {drafts} = await api("reel-status");
      const key = signature(drafts);
      if (generation !== epoch || document.hidden ||
          drafts.some(x=>!x.missed && ["running","queued"].includes(x.state))) return;
      if (panel.open && waiting) {
        if (Array.from(panel.querySelectorAll("textarea")).some(el=>el.value) ||
            Array.from(panel.querySelectorAll("video")).some(el=>!el.paused)) return;
        await show(month,"",true);
      } else if (key && key !== seen && !panel.open) await show(undefined,"",true);
    } catch { /* Calendar remains available manually when the worker returns. */ }
    finally { polling = false; }
  }
  return {show:()=>show(), check, close:()=>panel.close()};
}
