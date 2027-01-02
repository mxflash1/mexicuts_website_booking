import { randomUUID, createHash } from "node:crypto";
import { studio } from "./studio.mjs";
import { studioSchedule } from "./knowledge.mjs";
import { reviewVideo } from "./deliveries.mjs";

const day = 86400000;
const start = Date.parse("2027-01-11T00:00Z"); // 10 am Brisbane
const preparationLead = 5 * 3600000;
const date = ms => new Date(ms).toISOString().slice(0, 10);
const missed = (slot, now) => Date.parse(slot + "T00:00Z") < now + 300000;
const check = (ok, message) => { if (!ok) throw Error(message); };

export const reelMode = enabled => ({enabled, firstRun: start - preparationLead});

export function slots(now) {
  // Start at 05:00 Monday local time. Catch up inside the same week only.
  const local = new Date(now + 36000000);
  const monday = Date.parse(date(+local)) - ((local.getUTCDay() + 6) % 7) * day;
  if (monday < start || now < monday - preparationLead) return [];
  return [0, 2, 4].map(offset => date(monday + offset * day));
}

export function reelReview(queue, {
  now = Date.now, enabled = false, trialVerified = false, api = studio,
  video = reviewVideo,
} = {}) {
  // One agent owns the queue. Serialise timer ticks, owner decisions and confirmations.
  let tail = Promise.resolve();
  const latest = () => {
    const byDate = new Map();
    for (const job of queue.weekly()) {
      const old = byDate.get(job.reel.slot);
      if (!old || old.reel.version < job.reel.version) byDate.set(job.reel.slot, job);
    }
    return [...byDate.values()].sort((a,b) => a.reel.slot.localeCompare(b.reel.slot));
  };
  async function produce(slot, prior, feedback, existing = []) {
    const version = (prior?.reel.version || 0) + 1;
    const topic = {1:"cut geometry and shape", 3:"styling and hair care", 5:"hair science"}[new Date(slot).getUTCDay()];
    const request = "Private MexiCuts standalone educational Trial Reel for " + slot +
      " v" + version + ". Read Style.md before scripting. Follow Jan04 v2. " +
      "Use a readable anonymous comment hook, moving physical reveal, factual animated demonstration and resolved ending. " +
      "Local placeholder narration only. No paid credits or publishing. " +
      (prior ? "Review Previous.mp4 and revise the prior draft using the supplied feedback. Keep the topic." :
        "Choose an unused evidence-backed topic about " + topic + ".");
    await queue.enqueue({
      type:"produce", count:1, message:request, request, day:slot, reel:{slot, version, ...(prior ? {previous:prior.outputs[0].id, previousHash:prior.render.hash} : {})},
      evidence:[{avoid:[...existing, ...queue.weekly().map(j => j.render?.title)].filter(Boolean).slice(-100)},
        ...(prior ? [{title:prior.render.title, caption:prior.render.caption,
          script:prior.render.script, feedback}] : [])],
    });
  }
  async function verify(job) {
    const {hash, studioId, caption} = job.render;
    const item = (await api("jobs")).find(x => x.id === studioId);
    check(item && item.title === job.render.title && item.review?.version === 1 && item.review.sha256 === hash &&
      item.review.caption === caption && !item.receipt && !item.scheduledFor &&
      (item.status === "ready" && !item.approval ||
       item.status === "approved" && item.review.approved &&
       item.approval?.version === 1 && item.approval.sha256 === hash &&
       item.approval.caption === caption), "Studio changed. Check the exact preview in My Edits.");
    return item;
  }
  async function available(job) {
    const schedule = await studioSchedule(api, new Date(now()), Infinity);
    check(schedule && !schedule.importStale && Date.parse(schedule.syncedAt) <= now(),
      "Refresh the Metricool import in Studio before scheduling.");
    check(!schedule.posts.some(p => Date.parse(p.when) === Date.parse(job.reel.slot + "T00:00Z") ||
      p.kind === "trial" && p.title?.trim().toLowerCase() === job.render.title.trim().toLowerCase()),
      "A matching post or occupied slot exists. Check Studio.");
    check(!missed(job.reel.slot, now()), "Slot missed. Keep private and choose a new slot in Studio.");
  }
  async function handle({action, id, token, feedback} = {}) {
    const jobs = latest();
    if (action === "mode") return reelMode(enabled);
    if (action === "managed") return {managed:queue.weekly().some(j => j.render?.studioId === id)};
    if (action === "tick") {
      if (!enabled) return {};
      const due = slots(now()).filter(slot => !missed(slot, now()) &&
        !jobs.some(j => j.reel.slot === slot));
      if (!due.length) return {};
      // A stale snapshot may still contain newer local Studio receipts.
      // If offline, private preparation can continue. Scheduling always requires a fresh check.
      const snapshot = await studioSchedule(api, new Date(now()), Infinity);
      const posts = snapshot?.posts || [];
      for (const slot of due) {
        if (missed(slot, now()) || posts.some(p =>
          Date.parse(p.when) === Date.parse(slot + "T00:00Z") &&
          (p.kind === "trial" || p.providers.some(([network])=>network === "instagram")))) continue;
        await produce(slot, null, null, posts.slice(0,45).map(p=>p.title));
      }
      return {};
    }
    if (action === "list") {
      return {enabled, trialVerified, slots:slots(now()), drafts:jobs.map(j => ({
        slot:j.reel.slot, version:j.reel.version, id:j.id, missed:missed(j.reel.slot, now()),
        state:j.state === "ready" ? j.decision?.state || "review" : j.state,
        token:j.decision?.token || j.id,
        ...(j.state === "ready" ? {title:j.render.title, caption:j.render.caption,
          studioId:j.render.studioId, videoId:j.outputs[0].id, hash:j.render.hash} : {}),
      }))};
    }
    const job = jobs.find(j => j.id === id);
    check(job && (job.decision?.token || job.id) === token, "Review changed. Refresh the calendar.");
    if (action === "retry" && ["blocked","cancelled"].includes(job.state)) {
      check(!missed(job.reel.slot, now()), "This slot has passed.");
      await queue.control("retry", id);
      return {};
    }
    check(job.state === "ready" && [undefined,"accepted"].includes(job.decision?.state),
      "This draft is no longer open for review.");
    const decide = state => queue.decide(job, {state, token:randomUUID(), at:now()});
    if (action === "reject") {
      await decide("rejected");
      return {};
    }
    check(!missed(job.reel.slot, now()), "This slot has passed. The draft stays private.");
    if (action === "change") {
      check(typeof feedback === "string" && feedback.trim() && feedback.length <= 1500,
        "Describe the requested changes in up to 1,500 characters.");
      await produce(job.reel.slot, job, feedback.trim());
      return {};
    }
    const {hash, caption, title, studioId} = job.render;
    if (action === "accept") {
      check(!job.decision && createHash("sha256").update(await video(job.outputs[0].id)).digest("hex") === hash,
        "Check the saved video before accepting.");
      await verify(job);
      await decide("accepted");
      return {};
    }
    check(["preview","confirm"].includes(action) && job.decision?.state === "accepted",
      "Accept this version first.");
    check(trialVerified, "Trial-only scheduling needs verification. Use Studio My Edits.");
    const item = await verify(job);
    await available(job);
    const scheduleAt = job.reel.slot + "T10:00";
    if (action === "preview") return {message:"Schedule Instagram Trial Reel only · " +
      scheduleAt + " Brisbane · Automatic sharing off\n" + title + " · v" + job.reel.version +
      " · " + studioId + "\n" + caption};
    const path = "jobs/" + studioId + "/";
    if (item.status === "ready")
      await api(path + "approve", {version:1, sha256:hash, caption});
    check((await verify(job)).status === "approved", "Studio approval could not be verified.");
    await available(job);
    // A timeout after dispatch is ambiguous. Never automatically replay the write.
    await decide("check Studio");
    await api(path + "publish", {scheduleAt, platforms:["instagram"],
      instagramMode:"trial", autoShare:false, shareToEveryone:false});
    await decide("requested");
    return {message:"Studio accepted the scheduling request. Check the receipt for status."};
  }
  return input => {
    const result = tail.then(() => handle(input));
    tail = result.catch(() => {});
    return result;
  };
}

// Query the running scheduler. A ready code job is not proof of activation.
export function reelStatusAnswer(state, now = Date.now()) {
  if (typeof state?.enabled !== "boolean")
    return "The Monday Reels Maker worker did not report its status. No settings changed.";
  if (!state.enabled) return "Monday Reels Maker is installed. Weekly draft preparation is off.";
  const first = state.firstRun;
  const when = Number.isFinite(first) ? new Date(first).toLocaleString("en-AU", {
    timeZone:"Australia/Brisbane",weekday:"long",day:"numeric",month:"long",year:"numeric",
    hour:"numeric",minute:"2-digit",hour12:true
  }) : "";
  const schedule = when ? (now < first ? " The first run is scheduled for " + when + " Brisbane time." :
    " Preparation is scheduled every Monday at " + new Date(first).toLocaleTimeString("en-AU",{timeZone:"Australia/Brisbane",hour:"numeric",minute:"2-digit",hour12:true}) + " Brisbane time.") : "";
  return "Monday Reels Maker is installed and enabled." + schedule +
    " It prepares up to three private drafts for your review each week. Nothing posts automatically.";
}
