import { homeInbox } from "./inbox.mjs";

const actions = new Map([
  ["shareTrial", ["Share to everyone", "Share with everyone"]],
  ["pin", ["Pin to your profile"]],
  ["unpin", ["Unpin from your profile"]],
  ["commentsOff", ["Turn off commenting"]],
  ["commentsOn", ["Turn on commenting"]],
  ["hideLikes", ["Hide like count to others", "Hide like count"]],
  ["showLikes", ["Unhide like count to others", "Unhide like count"]],
  ["inspect", []],
]);
async function published() {
  const origin = "http://127.0.0.1:8787";
  const response = await fetch(origin + "/api/studio/schedule", {
    headers: { Origin: origin },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Studio schedule unavailable.");
  return (await response.json()).posts;
}
const normal = (s) =>
  s
    .toLowerCase()
    .replace(/\s*·\s*mexicuts$/i, "")
    .replace(/[^\p{L}\d]+/gu, " ")
    .trim();
export async function instagramPost(
  { operation, request },
  { read = published, invoke = homeInbox } = {},
) {
  const labels = actions.get(operation);
  if (!labels || !request)
    return { message: "Which Instagram post and action do you mean?" };
  const direct = request.match(
    /^https:\/\/(?:www\.)?instagram\.com\/(?:reels?|p)\/([\w-]{5,32})\/?(?:\?.*)?$/,
  )?.[1];
  const posts = direct ? [] : await read();
  const candidates = posts.flatMap((post) => {
    if (
      post.status !== "published" ||
      (operation === "shareTrial" && post.kind !== "trial")
    )
      return [];
    const provider = post.providers?.find(
      (p) => p.network === "instagram" && p.status === "PUBLISHED",
    );
    const url = provider?.publicUrl || provider?.id;
    const code = url?.match?.(
      /^https:\/\/www\.instagram\.com\/(?:reels?|p)\/([\w-]{5,32})\/?(?:\?.*)?$/,
    )?.[1];
    if (!code) return [];
    return [{ code, title: post.title, when: post.scheduledFor }];
  });
  const query = normal(request);
  const matches = direct
    ? [{ code: direct, title: "Instagram post " + direct }]
    : candidates.filter(
        (p) => p.code === request || (query && normal(p.title) === query),
      );
  if (request === "latest" && candidates.length)
    matches.push(
      ...candidates
        .sort((a, b) => Date.parse(b.when) - Date.parse(a.when))
        .slice(0, 1),
    );
  if (matches.length !== 1)
    return {
      message:
        "I couldn’t identify one published Instagram post in Studio. Give me its exact title or Instagram link.",
    };
  const { title, code } = matches[0];
  const url = "https://www.instagram.com/p/" + code + "/";
  let verified = false,
    openedInsights = false;
  const seen = new Set();
  for (const path of ["/p/" + code + "/", "/reel/" + code + "/"]) {
    const base = { platform: "Instagram", path };
    let check;
    try {
      check = JSON.parse(
        await invoke({ ...base, op: "inspectPost", label: labels[0] || "" }),
      );
    } catch {
      continue;
    }
    if (!check.verified || !Array.isArray(check.actions)) continue;
    verified = true;
    openedInsights ||= check.insights === "opened";
    for (const item of check.actions) seen.add(item);
    const matched = check.actions.filter((a) => labels.includes(a));
    if (matched.length !== 1) continue;
    const label = matched[0];
    return {
      message: label + " on @mexi_cuts?\n" + title + "\n" + url,
      confirmLabel: label,
      async run() {
        const result = await invoke({
          ...base,
          op: "applyPost",
          label,
          confirmed: true,
        });
        if (result === "verified")
          return "Instagram confirmed “" + label + "” on " + title + ".";
        if (result === "unavailable")
          return "I couldn’t verify the account, post and button again. Check Instagram before retrying.";
        return (
          "Check Instagram before retrying. I couldn’t verify the final result for " +
          title +
          ". " +
          url
        );
      },
    };
  }
  if (!verified)
    return {
      message:
        "I couldn’t verify @mexi_cuts on the home server for " +
        url +
        ". No change made.",
    };
  if (operation === "shareTrial") {
    const reason = openedInsights
      ? "I opened Insights but couldn’t verify a unique Share to everyone button."
      : "I couldn’t verify the sharing control in Instagram Web’s Insights.";
    return {
      message:
        reason +
        " Nothing changed. In the Instagram app, open " +
        title +
        " → View insights → Share to everyone. If it’s already shared, no action is needed.\n" +
        url,
    };
  }
  const detail = labels.length
    ? "Instagram Web didn’t show “" +
      labels[0] +
      "” for " +
      title +
      ". No change made. Open it in the Instagram app."
    : "Available Jarvis controls on this Instagram post: " +
      ([...seen].join(", ") || "none") +
      ".";
  return { message: detail + "\n" + url };
}
