import { readFile, writeFile, unlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import os from "node:os";
const home = os.homedir();
export function weeklyReels({
  root = path.join(home, "Desktop/mexicuts/Local Motion/Weekly"),
  hook = path.join(home, ".local/share/mexicuts-voice/personal/weekly-hook"),
  send = fetch,
  privateReview = async () => false,
  now = () => Date.now(),
} = {}) {
  const pending = new Map();
  async function load() {
    const date = new Date(now() + 36000000);
    date.setUTCDate(date.getUTCDate() + 7 - ((date.getUTCDay() + 6) % 7));
    const week = date.toISOString().slice(0, 10),
      dir = path.join(root, week);
    let raw, plan;
    try {
      raw = await readFile(path.join(dir, "plan.json"), "utf8");
      plan = JSON.parse(raw);
      if (
        plan.week !== week ||
        !Array.isArray(plan.ideas) ||
        plan.ideas.length !== 3 ||
        !plan.ideas.every(
          (x) =>
            x &&
            ["pitch", "claim", "action", "script", "source", "caption"].every(
              (k) => typeof x[k] === "string" && x[k].trim(),
            ) &&
            x.pitch.length <= 140 &&
            x.script.length <= 600 &&
            /^https:\/\//.test(x.source),
        )
      )
        return null;
    } catch {
      return null;
    }
    return {
      week,
      dir,
      plan,
      sha256: createHash("sha256").update(raw).digest("hex"),
    };
  }
  return async function reply(uid, message, history = [], brief = "") {
    const q = message
      .trim()
      .replace(/^(?:hey )?jarvis[, ]+/i, "")
      .replace(/[.!?]+$/, "")
      .toLowerCase();
    const prior = pending.get(uid);
    pending.delete(uid);
    // Do not offer or redeem the older paid hook while private production is active.
    if ((prior || brief || /reel|video ideas/.test(q)) && await privateReview()) {
      const hint = "Open the Reel calendar to review this week’s private drafts. Scheduling requires separate confirmation.";
      if (brief) return new Date(now() + 36000000).getUTCDay() === 1 ? brief + "\n\n" + hint : brief;
      return /^(?:my |weekly |mexicuts )?(?:reel ideas|video ideas|reel briefing|weekly reels)$/.test(q) ||
        (prior && /^yes( please)?$/.test(q)) ? hint : null;
    }
    if (
      prior &&
      /^yes( please)?$/.test(q) &&
      history.at(-1)?.role === "assistant" &&
      history.at(-1).text.endsWith(prior.question)
    ) {
      const current = await load();
      if (
        !current ||
        current.sha256 !== prior.sha256 ||
        now() - prior.at > 1800000
      )
        return "That pitch has changed or expired. Ask for the reel ideas again.";
      const file = path.join(current.dir, "approved.json");
      const url = new URL((await readFile(hook, "utf8")).trim());
      if (url.protocol !== "https:") throw Error("Reel delivery unavailable.");
      try {
        await writeFile(
          file,
          JSON.stringify({
            week: current.week,
            sha256: current.sha256,
            approvedAt: new Date(now()).toISOString(),
            takes: 3,
          }),
          { flag: "wx", mode: 0o600 },
        );
      } catch (e) {
        if (e.code === "EEXIST") return "That week is already approved.";
        throw e;
      }
      let response;
      try {
        response = await send(url, {
          method: "POST",
          redirect: "error",
          headers: { "content-type": "application/json" },
          body: "{}",
          signal: AbortSignal.timeout(12000),
        });
      } catch {
        return "Approval saved. I couldn’t verify the production handoff. Check the weekly queue before retrying.";
      }
      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) await unlink(file);
        return "I couldn’t confirm production. Check the weekly queue.";
      }
      return "I’ve queued all three MexiCuts reels for private review. Nothing will be posted.";
    }
    if (
      !brief &&
      !/^(?:my |weekly |mexicuts )?(?:reel ideas|video ideas|reel briefing|weekly reels)$/.test(
        q,
      )
    )
      return null;
    if (brief && new Date(now() + 36000000).getUTCDay() !== 1) return brief;
    const current = await load();
    if (!current)
      return brief || "There’s no complete pitch for next week yet.";
    const { week, dir, plan, sha256 } = current;
    const approved = await readFile(
      path.join(dir, "approved.json"),
      "utf8",
    ).catch(() => null);
    const prefix = brief ? brief + "\n\n" : "";
    if (approved)
      return prefix + "Next week’s MexiCuts reels are already approved.";
    const date = new Date(week + "T00:00:00Z").toLocaleDateString("en-AU", {
      timeZone: "UTC",
      day: "numeric",
      month: "long",
    });
    const question =
      "MexiCuts for the week of " +
      date +
      ". " +
      plan.ideas
        .map((x, i) => ["Monday", "Wednesday", "Friday"][i] + ", " + x.pitch)
        .join(" ") +
      " Say yes to make all three as private drafts with one paid Rusty B take each. I won’t post them.";
    pending.set(uid, { at: now(), question, sha256 });
    return prefix + question;
  };
}
