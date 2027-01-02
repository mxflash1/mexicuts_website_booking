import { commitments } from "./commitments.mjs";
import { conversationRoute, recentHistory } from "./work-intent.js";
import { briefRequest } from "./brief-intent.js";
import { calendarRequest } from "./calendar.js";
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
    promises = commitments,
    runtime,
    signal,
  },
) {
  const { message, project, workId, previousTopic } = input;
  const history = recentHistory(input.history);
  if (input.socialId || input.macItem || hermesRoute(message)) return null;
  if (runtime) {
    const reply = promises.command(input, day);
    if (reply) return { plan: { message: reply } };
    // Selections and explicit confirmations stay bound to their original
    // owner session. No free-form planner text is accepted as confirmation.
    // Private message contents must stay with the inbox handler.
    if (
      /^(?:read|open|show|connect|check|list)\b.*\b(?:i[ -]?messages?|dms?|inbox|client texts|client messages)\b/i.test(
        message.trim(),
      ) ||
      /\bi[ -]?message\s+(?:to )?(?:\+|[\w.+-]+@)/i.test(message) ||
      (!runtime.t3 && /\bi[ -]?messages?\b/i.test(message))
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
