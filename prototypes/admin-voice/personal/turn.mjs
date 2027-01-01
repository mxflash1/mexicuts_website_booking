import { conversationRoute, recentHistory } from "./work-intent.js";
import { briefRequest } from "./brief-intent.js";
import { calendarRequest } from "./calendar.js";
import { quickVoice } from "./reflex.mjs";
import { topics } from "./knowledge.mjs";
import { brisbaneDate } from "../model.mjs";

// Called only after the gateway has established the private owner session.
// No generated text ever goes back through a command parser.
export async function privateTurn(
  input,
  {
    runAgent,
    hermesRoute,
    tasks,
    day = brisbaneDate(),
    runtime,
    signal,
    voice,
  },
) {
  const { message, project, workId, previousTopic } = input;
  const history = recentHistory(input.history);
  if (input.socialId || input.macItem || hermesRoute(message)) return null;
  if (runtime) {
    // Selections and explicit confirmations stay bound to their original
    // owner session. No free-form planner text is accepted as confirmation.
    // Private message contents must stay with the inbox handler.
    if (
      /\bi[ -]?messages?\b|\b(?:instagram|tik[ -]?tok|client|mexi ?cuts)\b.*\b(?:dms?|messages?|inbox|reply|enquiries)\b/i.test(
        message,
      )
    )
      return null;
    if (
      /^(?:yes(?: please)?|no|confirm(?: send)?|cancel)[.!?]*$/i.test(
        message.trim(),
      )
    )
      return null;
    if (
      !project &&
      !workId &&
      briefRequest(message) &&
      conversationRoute(message, history) === "conversation"
    ) {
      return { route: "brief" };
    }
    if (
      input.spoken === true &&
      voice &&
      !project &&
      !topics(message, history).studio
    ) {
      let source;
      try {
        const plan = await quickVoice(message, {
          ...voice,
          signal,
          readOnly: true,
          onRoute: ({ via }) => {
            source = via === "jev" ? "jev" : "local_voice";
          },
        });
        signal?.throwIfAborted();
        if (plan?.kind === "answer" && !plan.run && !plan.actionId) {
          await runtime.record?.(source, "answered");
          return { plan };
        }
      } catch (error) {
        if (signal?.aborted) throw error;
        if (source) await runtime.record?.(source, "unavailable");
      }
    }
    return runtime.turn({ ...input, history }, { signal });
  }
  // Standalone clients without an installed registry retain local routing.
  const route = conversationRoute(message, history);
  // Positional references need the exact card order held by projectAnswer.
  if (
    route === "conversation" &&
    input.visibleProjects?.length &&
    /\b(?:first|second|third|fourth|last|those|these|number \d+)\b/i.test(
      message,
    )
  )
    return null;
  if (
    route === "specialist" ||
    (route === "conversation" &&
      (briefRequest(message) || calendarRequest(message, day, previousTopic)))
  )
    return null;
  let openTasks;
  if (/\b(?:tasks?|to[ -]?do|outstanding work|work list)\b/i.test(message)) {
    try {
      const open = tasks.read().filter((t) => !t.done);
      openTasks = {
        count: open.length,
        items: open.slice(0, 20).map((t) => t.text.slice(0, 180)),
      };
    } catch {
      openTasks = { unavailable: true };
    }
  }
  return runAgent(
    {
      message,
      history,
      project,
      workId,
      openTasks,
      recall: route === "recall",
      readOnly: route !== "work",
    },
    true,
  );
}
