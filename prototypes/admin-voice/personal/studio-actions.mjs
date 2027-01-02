import { runAgent } from "./agent-client.mjs";
import { reelAnalytics } from "./metricool.mjs";
export const studioKinds = [
  "dailyIdea",
  "dailyEdit",
  "haircutPlan",
  "removeHaircutPlan",
  "storyHighlight",
  "editDate",
  "storyPublish",
  "reelResults",
  "similarIdea",
  "templates",
  "useTemplate",
  "newEdit",
  "editBrief",
  "editTrack",
  "editStyle",
  "trashEdit",
  "restoreEdit",
  "clips",
  "clipNote",
  "labelClip",
  "submitEdit",
  "stories",
  "storyCategory",
  "storyAudio",
  "storyTake",
  "storyApprove",
  "storyReject",
  "storyRestore",
  "storyRefresh",
  "series",
  "approveSeries",
  "weekly",
  "weeklyAccept",
  "weeklyReject",
  "weeklyChange",
  "weeklyRetry",
];
const phone = /^phone-[a-f0-9]{16}$/;
function check(ok, msg = "The selection changed. Review it again.") {
  if (!ok) throw Object.assign(Error(msg), { publicReason: msg });
}
function pick(items, target) {
  const matches = items.filter(
    (x) =>
      target &&
      [
        x.id,
        x.title,
        x.slot,
        x.batch,
        x.name,
        x.originalName,
        x.key,
        x.label,
      ].some(
        (v) =>
          v && String(v).trim().toLowerCase() === target.trim().toLowerCase(),
      ),
  );
  check(
    matches.length === 1,
    "Use one exact title or ID. Multiple or missing matches cannot be changed.",
  );
  return matches[0];
}
function list(rows) {
  return { message: rows.join("\n").slice(0, 4900) || "No matching records." };
}
const unchanged = (x, y) => JSON.stringify(x) === JSON.stringify(y);
function preview(label, detail, selected, load, apply) {
  const before = JSON.stringify(selected);
  return {
    message: label + "?\n" + detail,
    confirmLabel: label,
    run: async () => {
      check(JSON.stringify(await load()) === before);
      await apply();
      return label + " · Studio accepted the change.";
    },
  };
}
export function rankReels(rows) {
  const count = (value) =>
    value != null && /^\d+$/.test(String(value)) ? Number(value) : null;
  return rows
    .flatMap(([day, text, url, interactions, reach, saves, shares, views]) => {
      const id = String(url).match(
        /^https:\/\/(?:www\.)?instagram\.com\/reel\/([\w-]+)\/?(?:\?.*)?$/,
      )?.[1];
      if (!id || count(interactions) === null) return [];
      return [
        {
          id,
          day,
          title: String(text || "")
            .split("\n")[0]
            .slice(0, 120),
          url,
          interactions: count(interactions),
          reach: count(reach),
          saves: count(saves),
          shares: count(shares),
          views: count(views),
        },
      ];
    })
    .sort(
      (a, b) =>
        b.interactions - a.interactions ||
        (b.views ?? -1) - (a.views ?? -1) ||
        a.id.localeCompare(b.id),
    );
}
const agent = (input) => runAgent({ reels: input });
export async function studioAction(
  p,
  api,
  { reels = agent, analytics = reelAnalytics } = {},
) {
  const { kind, target, text = "" } = p;
  if (["reelResults", "similarIdea"].includes(kind)) {
    const rows = rankReels(await analytics());
    if (kind === "reelResults")
      return list([
        "Instagram Reels · 30 days · ranked by interactions",
        ...rows
          .slice(0, 12)
          .map(
            (r, i) =>
              `${i + 1}. ${r.title} · ${r.id} · ${r.interactions} interactions · ${r.views ?? "—"} views · ${r.saves ?? "—"} saves · ${r.shares ?? "—"} shares`,
          ),
        ...(!rows.length ? ["No measured Reels."] : []),
      ]);
    const select = (xs) =>
      /^#?[1-9]\d?$/.test(target)
        ? xs[Number(target.replace("#", "")) - 1]
        : pick(xs, target);
    const r = select(rows);
    check(r && r.title, "Choose a measured Reel with a caption by rank or ID.");
    const title = ("Follow-up · " + r.title).slice(0, 100);
    const context =
      (text.trim() ||
        "Answer a common follow-up question with a different client example, demonstrate the technique, then show the result.") +
      "\nInspiration: " +
      r.title +
      "\n" +
      r.url +
      " · " +
      r.interactions +
      " interactions, measured over the last 30 days.";
    return preview(
      "Save similar idea",
      title + "\n" + context,
      r.id,
      async () => select(rankReels(await analytics()))?.id,
      () => api("ideas", { title, context }),
    );
  }
  if (kind === "dailyIdea" || kind === "dailyEdit") {
    const load = async () => pick(await api("ideas"), target),
      idea = await load();
    check(!idea.archived, "Restore the idea first.");
    if (kind === "dailyEdit")
      return preview(
        "Generate private daily edit",
        idea.title + " · starts the editing worker",
        idea,
        load,
        () => api("daily/create", { ideaId: idea.id }),
      );
    check(["on", "off"].includes(text), "Specify on or off.");
    return preview("Daily idea · " + text, idea.title, idea, load, () =>
      api("ideas", { ...idea, dailyEligible: text === "on" }),
    );
  }
  if (kind === "haircutPlan" || kind === "removeHaircutPlan") {
    const rows = async () => (await api("schedule")).haircuts;
    if (kind === "removeHaircutPlan") {
      const load = async () => pick(await rows(), target),
        entry = await load();
      return preview(
        "Remove Studio calendar entry",
        entry.title + " · " + entry.completedOn,
        entry,
        load,
        () => api("schedule/haircuts/remove", { id: entry.id }),
      );
    }
    check(
      target && target.length <= 100 && /^\d{4}-\d\d-\d\d$/.test(p.date),
      "Give a title and completion date.",
    );
    return preview(
      "Add Studio calendar entry",
      target + " · " + p.date,
      false,
      async () =>
        (await rows()).some(
          (x) => x.title === target && x.completedOn === p.date,
        ),
      () => api("schedule/haircuts", { title: target, completedOn: p.date }),
    );
  }
  if (kind.startsWith("weekly")) {
    const load = async () => (await reels({ action: "list" })).drafts;
    const drafts = await load();
    if (kind === "weekly")
      return list(
        drafts.map((x) =>
          [x.slot, x.title || x.id, x.state, "v" + x.version].join(" · "),
        ),
      );
    const item = pick(drafts, target),
      action = kind.slice(6).toLowerCase();
    check(
      ["accept", "reject", "change", "retry"].includes(action) &&
        item.token &&
        item.id,
    );
    check(
      action !== "change" || (text.trim() && text.length <= 1500),
      "Describe the revision.",
    );
    check(
      action === "retry"
        ? ["blocked", "cancelled"].includes(item.state)
        : ["review", "accepted"].includes(item.state),
      "Choose an open draft.",
    );
    return preview(
      "Weekly draft · " + action,
      [
        item.title,
        item.slot,
        "v" + item.version,
        item.caption,
        text,
        "No scheduling or posting.",
      ]
        .filter(Boolean)
        .join("\n"),
      item,
      async () => pick(await load(), target),
      () => reels({ action, id: item.id, token: item.token, feedback: text }),
    );
  }
  if (kind === "series" || kind === "approveSeries") {
    const load = () => api("series"),
      groups = await load();
    if (kind === "series")
      return list(
        groups.map((g) =>
          [
            g.batch,
            g.count + " episodes",
            g.approved ? "approved" : "for review",
          ].join(" · "),
        ),
      );
    const g = pick(groups, target);
    check(
      !g.approved && g.digest && g.episodes.length > 0,
      "Choose an unapproved series batch.",
    );
    const detail = g.episodes
      .map((x) => x.at + " · " + x.id + " · " + x.caption)
      .join("\n");
    check(detail.length < 4200, "Review this long series directly in Studio.");
    return preview(
      "Approve series plan",
      g.batch +
        " · Instagram and TikTok at 6 pm Brisbane. Authorises the series schedule.\n" +
        detail,
      g,
      async () => pick(await load(), target),
      () =>
        api("series/approve", {
          batch: g.batch,
          digest: g.digest,
          confirm: true,
        }),
    );
  }
  if (kind.startsWith("stor")) {
    const rows = await api("stories?includeArchived=1");
    if (kind === "stories" && !target)
      return list(
        rows.map((x) => [x.title, x.id, x.category, x.status].join(" · ")),
      );
    const id = pick(rows, target).id;
    check(phone.test(id));
    const path = "stories/" + id,
      load = () => api(path),
      story = await load();
    check(story.id === id && Number.isInteger(story.revision));
    if (kind === "stories")
      return list([
        story.title + " · " + story.status + " · " + story.audio,
        ...story.clips.map((x) => x.label + " · " + x.key),
      ]);
    const action =
      kind === "storyTake" ? "change" : kind.slice(5).toLowerCase();
    const body = { revision: story.revision };
    check(
      [
        "highlight",
        "category",
        "audio",
        "change",
        "approve",
        "reject",
        "restore",
        "refresh",
        "publish",
      ].includes(action),
    );
    if (action === "highlight")
      check(
        story.status === "published",
        "Only published Stories can be marked added.",
      );
    if (action === "publish") {
      check(
        story.status === "approved" && story.hash,
        "Approve the current Story first.",
      );
      body.confirm = true;
    }
    if (action === "category") {
      check(
        ["Fade", "Scissors", "Designs"].includes(text),
        "Choose Fade, Scissors or Designs.",
      );
      body.category = text;
    }
    if (action === "audio") {
      check(["original", "muted"].includes(text));
      body.audio = text;
    }
    if (action === "change") body.key = pick(story.clips, text).key;
    if (action === "approve") {
      check(
        story.status === "review" && story.hash && story.category,
        "Review and categorise the current Story first.",
      );
      body.hash = story.hash;
    }
    return preview(
      "Story · " + action,
      [
        story.title,
        id,
        "v" + story.revision,
        story.category,
        text,
        action === "publish"
          ? "Publish this approved Instagram Story immediately."
          : "No publication.",
      ]
        .filter(Boolean)
        .join("\n"),
      story,
      load,
      () => api(path + "/" + action, body),
    );
  }
  if (kind === "templates" || kind === "useTemplate") {
    const load = async () => {
      const c = await api("library");
      return [...c.inspiration, ...c.references];
    };
    const rows = await load();
    if (kind === "templates")
      return list(
        rows
          .filter(
            (x) =>
              !target ||
              [x.title, x.id, x.owner]
                .join(" ")
                .toLowerCase()
                .includes(target.toLowerCase()),
          )
          .map((x) => (x.title || x.owner || "Creative") + " · " + x.id),
      );
    const ref = pick(rows, target);
    check(/^[\w-]+$/.test(ref.id));
    const body = {
      format: "reference",
      referenceId: ref.id,
      title: (text || ref.title || ref.id).slice(0, 100),
    };
    return preview(
      "Create draft from template",
      body.title + " · " + ref.id,
      ref,
      async () => pick(await load(), target),
      () => api("jobs", body),
    );
  }
  if (kind === "newEdit") {
    check(
      target && target.length <= 100 && text.trim() && text.length <= 6000,
      "Include a title and a brief.",
    );
    return preview(
      "Create edit",
      target + "\n" + text,
      false,
      async () => (await api("jobs")).some((j) => j.title === target),
      () => api("jobs", { title: target, format: "brief", notes: text }),
    );
  }
  const collection = kind === "restoreEdit" ? "jobs?trash=1" : "jobs";
  const load = async () => pick(await api(collection), target);
  const j = await load();
  check(phone.test(j.id));
  if (kind === "clips")
    return list(
      j.clips.map((c, i) =>
        [i + 1, c.originalName, c.stage, c.note].join(" · "),
      ),
    );
  const guard = async () =>
    check(
      !(await reels({ action: "managed", id: j.id })).managed,
      "Use weekly draft controls for this edit.",
    );
  await guard();
  let path,
    body = {},
    detail = text,
    label;
  if (
    ["clipNote", "labelClip", "submitEdit", "editBrief", "editStyle"].includes(
      kind,
    )
  )
    check(
      j.status === "collecting",
      "This edit is locked. Request a revision instead.",
    );
  switch (kind) {
    case "clipNote": {
      const index = Number(p.offset) - 1;
      check(
        Number.isInteger(index) &&
          j.clips[index] &&
          text.trim() &&
          text.length <= 500,
        "Choose a clip number and a note of up to 500 characters.",
      );
      path = "labels";
      label = "Replace clip note";
      detail = j.clips[index].originalName + " → " + text;
      body.clips = j.clips.map(({ id, stage, note }, i) => ({
        id,
        stage,
        note: i === index ? text : note,
      }));
      break;
    }
    case "labelClip": {
      const index = Number(p.offset) - 1;
      check(
        Number.isInteger(index) &&
          j.clips[index] &&
          [
            "unstyled_finished_haircut",
            "sea_salt_spray",
            "diffuser",
            "after_diffuser",
            "wax",
            "finished_1",
            "finished_2",
            "other",
            "exclude",
          ].includes(text),
        "Specify a clip number and stage.",
      );
      path = "labels";
      label = "Label clip";
      detail = j.clips[index].originalName + " → " + text;
      body.clips = j.clips.map(({ id, stage, note }, i) => ({
        id,
        stage: i === index ? text : stage,
        note,
      }));
      break;
    }
    case "editDate":
      check(
        /^\d{4}-\d\d-\d\d$/.test(p.date) &&
          Number.isFinite(Date.parse(p.date)) &&
          new Date(p.date).toISOString().startsWith(p.date) &&
          !["processing", "publish_requested", "published"].includes(j.status),
        "Choose an editable job and a valid haircut date.",
      );
      label = "Set completed haircut date";
      path = "details";
      detail = p.date;
      body = { haircutCompletedOn: p.date };
      break;
    case "editBrief":
      check(text.trim() && text.length <= 6000);
      label = "Replace brief";
      path = "details";
      body = { notes: text, haircutCompletedOn: j.haircutCompletedOn };
      break;
    case "editStyle": {
      const c = await api("caption-styles");
      const id = text === "auto" ? "auto" : pick(c.presets, text).id;
      check(id === "auto" || c.settings.enabledIds.includes(id));
      label = "Set edit captions";
      path = "details";
      body = { captionStyleId: id, haircutCompletedOn: j.haircutCompletedOn };
      break;
    }
    case "editTrack": {
      const track = pick((await api("soundtracks")).tracks, text);
      check(/^audio-[a-f0-9]{64}$/.test(track.id));
      label = "Set soundtrack";
      path = "soundtrack";
      body = { soundtrackId: track.id };
      detail = track.title + " · existing previews may be replaced.";
      break;
    }
    case "submitEdit":
      check(j.clips.some((c) => c.stage !== "exclude"));
      label = "Submit for editing";
      path = "submit";
      break;
    case "trashEdit":
      check(
        !j.receipt &&
          !j.scheduledFor &&
          !["processing", "published", "publish_requested"].includes(j.status),
      );
      label = "Move edit to trash";
      path = "delete";
      break;
    case "restoreEdit":
      label = "Restore edit";
      path = "restore";
      break;
    default:
      check(false, "Unsupported Studio change.");
  }
  return preview(
    label,
    j.title + " · " + j.id + "\n" + detail,
    j,
    async () => {
      await guard();
      return load();
    },
    async () => {
      await api("jobs/" + j.id + "/" + path, body);
      if (path === "labels" || path === "details") {
        const after = await api("jobs/" + j.id);
        check(
          after?.id === j.id &&
            (path === "labels"
              ? body.clips.every((c) =>
                  after.clips.some(
                    (x) =>
                      x.id === c.id &&
                      (x.note || "") === (c.note || "") &&
                      (x.stage || "") === (c.stage || ""),
                  ),
                )
              : Object.entries(body).every(
                  ([k, v]) =>
                    v === undefined ||
                    (k === "captionStyleId"
                      ? after.captionStyle?.selection
                      : after[k]) === v,
                )),
          "Save unverified. Check Studio before retrying.",
        );
      }
    },
  );
}
