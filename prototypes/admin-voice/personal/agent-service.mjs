import { reelReview } from "./reel-review.mjs";
import { createQueue } from "./jobs.mjs";
import http from "node:http";
import { access, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { vault } from "./brain.mjs";
import { deliveries } from "./deliveries.mjs";
import { unlink, chmod } from "node:fs/promises";
import { agentTurn } from "./agent.mjs";
import { socketPath } from "./agent-client.mjs";
process.umask(0o077);
await unlink(socketPath).catch((e) => {
  if (e.code !== "ENOENT") throw e;
});
const queue = createQueue();
await queue.init();
const weeklyDrafts = true;
const reels = reelReview(queue, {
  enabled: weeklyDrafts,
  trialVerified: process.env.JARVIS_STUDIO_TRIAL_VERIFIED === "1",
});
if (weeklyDrafts) {
  const tick = () => reels({action:"tick"}).catch(() =>
    console.error("Weekly Reel preparation unavailable. Retrying next minute."));
  tick();
  setInterval(tick, 60000).unref();
}
let running = 0;
const service = http.createServer(async (req, res) => {
  const send = (data) => res.end(JSON.stringify(data));
  if (req.method !== "POST" || req.url !== "/turn")
    return send({ error: "Unknown operation." });
  if (running >= 3)
    return send({
      error: "Three Jarvis requests are in progress. Try again shortly.",
    });
  running++;
  try {
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 50000) throw Error("Request too long.");
    }
    const { turn, force } = JSON.parse(body);
    if (turn.reels) return send({plan:await reels(turn.reels)});
    if (turn.jobs === true)
      return send({ plan: { jobs: queue.recent().slice(0, 8) } });
    if (turn.jobId)
      return send({ plan: await queue.control("status", turn.jobId) });
    if (turn.status === true) {
      const reviews = await deliveries();
      const dir = join(vault, "Notes", "Jarvis Work");
      if ((await realpath(dir)) !== dir)
        throw Error("Check your Jarvis work folder.");
      await access(dir, constants.R_OK | constants.W_OK);
      return send({
        plan: {
          jobs: queue.recent().slice(0, 4),
          reviews: reviews
            .slice(0, 4)
            .map(({ title, day }) => ({ title, day })),
        },
      });
    }
    let selected;
    const plan = await agentTurn(turn, {
      queue, force: force === true,
      onSelection: action => { selected = action; },
    });
    if (turn.runtime && plan && selected) plan.usedTool = selected;
    send({ plan });
  } catch (e) {
    // Keep tool diagnostics local. Don't log owner input, model output or vault contents.
    console.error(new Date().toISOString(), "Turn failed", e.code || e.name);
    send({
      error:
        e.code || e.message.length > 160
          ? "Jarvis couldn’t verify the result. Check saved work before retrying."
          : e.message,
    });
  } finally {
    running--;
  }
});
service.listen(socketPath, () => chmod(socketPath, 0o600));
