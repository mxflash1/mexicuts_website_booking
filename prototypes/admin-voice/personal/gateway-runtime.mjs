import { configuredPlanner } from "./t3-assistant.mjs";
import { activityStore, createRuntime, discover } from "./runtime.mjs";
import { reelStatusAnswer } from "./reel-review.mjs";
import { runAgent } from "./agent-client.mjs";
import { upgrade } from "./upgrade.mjs";
import { readProjects } from "./projects.mjs";
import { airCommand } from "./air.mjs";
import { appleBrief } from "./apple.mjs";
import { studioBrief, studioSchedule } from "./knowledge.mjs";
import { homedir } from "node:os";
import { join } from "node:path";

export async function gatewayRuntime(tasks) {
  const activity = activityStore(
    join(homedir(), ".local/share/jarvis/activity.json"),
  );
  const planner = await configuredPlanner(runAgent);
  const runtime = createRuntime({
    registry: await discover(),
    activity,
    runAgent: planner,
    services: {
      activity: async () => (await activity.recent()).reverse(),
      worker: () => runAgent({ status: true }),
      reelMode: async () => {
        const mode = await runAgent({ reels: { action: "mode" } });
        if (typeof mode.enabled !== "boolean") throw Error("Unknown mode");
        return reelStatusAnswer(mode);
      },
      async reelDetails() {
        const { enabled, trialVerified, slots, drafts } = await runAgent({
          reels: { action: "list" },
        });
        return {
          enabled,
          trialVerified,
          slots,
          drafts: drafts
            .slice(-12)
            .map(({ slot, state, missed, version }) => ({
              slot,
              state,
              missed,
              version,
            })),
        };
      },
      async installations() {
        const { jobs } = await runAgent({ jobs: true });
        return Promise.all(
          jobs
            .filter((j) => j.type === "code")
            .map(async (j) => {
              const status = await upgrade({ jobId: j.id, action: "status" });
              return {
                jobId: j.id,
                title: j.title,
                build: j.state,
                installation: status.state,
                at: status.at,
              };
            }),
        );
      },
      async projects() {
        return (await readProjects()).map(
          ({ title, status, next, blockers }) => ({
            title,
            status,
            next,
            blockers,
          }),
        );
      },
      tasks() {
        const rows = tasks.read(),
          open = rows.filter((x) => !x.done);
        return {
          open: open.length,
          completed: rows.length - open.length,
          items: open.slice(0, 30).map((x) => x.text),
        };
      },
      async device() {
        const mac = await airCommand({ op: "status", value: "" });
        const apple = await airCommand({
          op: "apple",
          value: { op: "status" },
        });
        const { events, reminders, microphone } = apple.result || {};
        return {
          online: !!mac,
          accessibility: mac.access,
          events,
          reminders,
          microphone,
        };
      },
      agenda: () => appleBrief(),
      async studio() {
        const [counts, schedule] = await Promise.all([
          studioBrief(),
          studioSchedule(),
        ]);
        return {
          counts,
          syncedAt: schedule?.syncedAt,
          importStale: schedule?.importStale,
          posts:
            schedule?.posts
              ?.slice(0, 10)
              .map(({ title, when, kind }) => ({ title, when, kind })) ?? null,
        };
      },
    },
  });
  return {...runtime, t3: planner !== runAgent, business: planner !== runAgent ? prompt => planner({suite:true,prompt}) : null};
}

// Opening a review never installs an update. The owner still approves the
// exact file digest in the existing installer.
export async function reviewBuild(jobId, read = runAgent, status = upgrade) {
  const { jobs } = await read({ jobs: true });
  const choices = jobs.filter(
    (j) =>
      j.type === "code" && j.state === "ready" && (!jobId || j.id === jobId),
  );
  if (!choices.length)
    return {
      message:
        "No ready update was found in recent jobs. Check Work for its build status.",
    };
  if (choices.length > 1)
    return {
      message: "Which saved update should I open?",
      updates: choices.map((j) => ({ id: j.id, title: j.goal || j.title })),
    };
  const id = choices[0].id;
  const receipt = await status({ jobId: id, action: "status" });
  if (["installed", "installing"].includes(receipt.state))
    return {
      message:
        receipt.message || "This update is already installed or installing.",
    };
  const plan = await read({ jobId: id });
  if (!plan.job || plan.job.id !== id)
    throw Error("Could not verify the selected update.");
  return {
    ...plan,
    reviewUpdate: true,
    speech: "Review the saved changes and settings before installing.",
  };
}
