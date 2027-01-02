export async function capabilities({
  air,
  native,
  portfolio,
  read,
  feed,
  brief,
  worker,
  runtime,
}) {
  const [mac, apple, projects, shop, social, record, agent] =
    await Promise.allSettled([
      air({ op: "status", value: "" }),
      air({ op: "apple", value: { op: "status" } }),
      portfolio(),
      read(),
      feed(),
      brief(),
      worker?.(),
    ]);
  const access = apple.value?.result || {};
  const state = (k) =>
    access[k] === "granted"
      ? "Connected"
      : access[k] === "pending"
        ? "Needs permission"
        : access[k] === "denied"
          ? "Access denied"
          : "Unavailable";
  return {
    topic: "capabilities",
    title: "Connections & actions",
    summary:
      "The Air is " +
      (mac.value ? "online" : "unavailable") +
      ". " +
      (mac.value?.access === "yes" ? "Accessibility is enabled. " : "") +
      "Calendar · " +
      state("events") +
      ". Reminders · " +
      state("reminders") +
      ".",
    metrics: [
      ["MacBook Air", mac.value ? "Online" : "Offline"],
      ["Projects", projects.value?.length ?? "–"],
      ["Bookings", shop.value ? "Online" : "Offline"],
      ["iPhone", native?.registered("alert") ? "Registered" : "Not registered"],
    ],
    series: [],
    groups: [
      ...(runtime ? [{
        title: "Installed tools",
        items: runtime.catalog.map(t => t.name.replaceAll("_"," ")+" · "+t.permission+
          (t.status ? (!t.status.ok ? " · check failed" : typeof t.status.value==="string" ? " · "+t.status.value : " · checked") : "")),
      }, ...(runtime.unavailable.length ? [{title:"Unavailable modules",items:runtime.unavailable}] : [])] : []),
      {
        title: "Private Jarvis worker",
        items: agent.value
          ? [
              "Home server · Online",
              "Second Brain · Jarvis Work can read and write",
              "Drafts stay private. Publishing and messages require confirmation.",
              ...(agent.value.jobs || []).map((j) => j.title + " · " + j.stage),
              ...agent.value.reviews.map((r) => r.day + " · " + r.title),
            ]
          : ["Worker or vault unavailable. Check the home server."],
      },
      {
        title: "Computer",
        items: [
          access.commandJ
            ? "Hold Command–J to talk, release to send"
            : access.hotkey
              ? "Hold Control–Option–Space to talk, release to send"
              : "Check the push-to-talk shortcut",
          access.microphone === "granted"
            ? "Microphone · Connected"
            : "Allow microphone access on the Air",
          mac.value?.message || "Wake the Air and connect Tailscale.",
          "Open Obsidian",
          "List my Downloads",
          "Find invoice in Documents",
          "Reveal my latest download",
          "List my Mac shortcuts",
          "Start a Mac task: prepare a report in a separate window",
        ],
      },
      {
        title: "Schedule & work",
        items: [
          "Calendar · " + state("events"),
          "Reminders · " + state("reminders"),
          "What do I need to do next?",
          "Show my daily brief",
          "Add a task: review tomorrow’s bookings",
          "Show pending bookings",
          "Draft a reply in Work",
        ],
      },
      {
        title: "Second Brain & business",
        items: [
          "Search my Second Brain for pricing",
          "Compare bookings this week and last week",
          "Show my projects",
          "Show my unread email",
          "TikTok · " + (social.value ? "Snapshot available" : "Unavailable"),
          "Inbox brief · " + (record.value?.mailAt ? "Compiled" : "Pending"),
          "iPhone calls · " +
            (native?.registered("voip") ? "Registered" : "Not registered"),
        ],
      },
    ],
  };
}
