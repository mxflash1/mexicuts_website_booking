// Isolated WebKit world. Inspection may open only Insights and the post options menu.
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const all = (s) => [...document.querySelectorAll(s)];
const visible = (e) => {
  const r = e.getBoundingClientRect();
  return (
    r.width > 0 &&
    r.height > 0 &&
    r.bottom > 0 &&
    r.top < innerHeight &&
    !e.disabled &&
    e.getAttribute("aria-disabled") !== "true"
  );
};
const clean = (s) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim();
const label = (e) =>
  clean(
    e.getAttribute("aria-label") ||
      e.querySelector("svg[aria-label]")?.getAttribute("aria-label") ||
      e.innerText,
  );
// Instagram's Insights route uses the decimal media ID encoded by the
// permalink shortcode. Keep the full integer precision when changing views.
const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const mediaId = [...req.path.split("/")[2]].reduce(
  (id, char) => id * 64n + BigInt(alphabet.indexOf(char)),
  0n,
);
let enteredInsights = false;
const sameInsights = () =>
  enteredInsights &&
  location.pathname.replace(/\/$/, "") === "/insights/media/" + mediaId;
const valid = () =>
  location.origin === "https://www.instagram.com" &&
  (sameInsights() ||
    [
      req.path,
      "/mexi_cuts" + req.path,
      req.path.replace("/reel/", "/reels/"),
    ].includes(location.pathname)) &&
  Date.now() / 1000 < req.expires - 1;
const buttons = () =>
  all('button,[role="button"],[role="menuitem"]').filter(visible);
const reel = location.pathname.startsWith("/reels/");
// Insights replaces the profile navigation. Trust only the same in-page
// transition opened below from the verified owner and exact post.
const own = () =>
  sameInsights()
    ? !document.querySelector('input[name="username"]') &&
      !all('nav a[href], [role="navigation"] a[href]').some(
        (a) =>
          visible(a) &&
          a.querySelector("img") &&
          /^\/[\w.]+\/$/.test(a.pathname) &&
          a.pathname !== "/mexi_cuts/",
      )
    : all('a[href="/mexi_cuts/"]').some(
        (a) =>
          visible(a) && !a.closest("main,article") && a.querySelector("img"),
      ) &&
      (reel
        ? buttons().some((b) => label(b) === "Share post by mexi_cuts")
        : all('main a[href="/mexi_cuts/"],article a[href="/mexi_cuts/"]').some(
            (a) => visible(a) && clean(a.innerText) === "mexi_cuts",
          ));
const controls = [
  "Share to everyone",
  "Share with everyone",
  "Pin to your profile",
  "Unpin from your profile",
  "Turn off commenting",
  "Turn on commenting",
  "Hide like count",
  "Unhide like count",
  "Hide like count to others",
  "Unhide like count to others",
];
const targets = () =>
  buttons().filter(
    (b) =>
      controls.includes(label(b)) &&
      (sameInsights() ||
        b.closest('main,article,[role="dialog"],[role="menu"]')),
  );
for (let i = 0; i < 20 && valid() && !own(); i++) await wait(250);
if (!valid() || !own()) return "unavailable";
await wait(500);
const sharing = /^Share (to|with) everyone$/.test(req.label);
const shareButton = (b) => /^Share (to|with) everyone$/.test(label(b));
const hasTarget = () =>
  targets().some((b) => (sharing ? shareButton(b) : label(b) === req.label));
let insights = "not found";
async function openInsights() {
  if (!sharing || !valid() || !own() || hasTarget()) return false;
  const links = all(
    'button,[role="button"],[role="menuitem"],a[href],[role="link"]',
  ).filter(
    (b) =>
      visible(b) &&
      b.closest('main,article,[role="dialog"],[role="menu"]') &&
      /^View (?:reel |post )?insights$/i.test(label(b)) &&
      (!b.href || new URL(b.href, location.href).origin === location.origin),
  );
  if (links.length !== 1) return false;
  enteredInsights = true;
  links[0].click();
  insights = "opened";
  for (let i = 0; i < 16 && valid(); i++) {
    await wait(200);
    if (hasTarget()) break;
  }
  return true;
}
if (!(await openInsights()) && valid() && own() && !hasTarget()) {
  const more = buttons().filter(
    (b) =>
      b.closest("main,article") &&
      label(b) === (reel ? "More" : "More options"),
  );
  if (more.length === 1) {
    more[0].click();
    await wait(850);
    await openInsights();
  }
}
if (!valid() || !own()) return "unavailable";
const matches = targets().filter((b) => label(b) === req.label);
if (req.op === "inspectPost")
  return JSON.stringify({
    verified: true,
    insights,
    actions: targets().map(label),
  });
if (
  req.op !== "applyPost" ||
  matches.length !== 1 ||
  (sharing && targets().filter(shareButton).length !== 1) ||
  req.confirmed !== true ||
  !valid() ||
  !own()
)
  return "unavailable";
const previousDialogs = new Set(all('[role="dialog"]'));
matches[0].click();
await wait(1200);
const prompt = buttons().filter(
  (b) =>
    b.closest('[role="dialog"]') &&
    !previousDialogs.has(b.closest('[role="dialog"]')) &&
    shareButton(b) &&
    b !== matches[0],
);
if (
  valid() &&
  own() &&
  prompt.length === 1 &&
  /^Share (to|with) everyone$/.test(req.label)
) {
  prompt[0].click();
  await wait(1200);
}
if (
  sharing &&
  valid() &&
  own() &&
  all('[role="status"],[role="alert"]').some(
    (e) =>
      visible(e) &&
      /^(?:(?:your |the )?(?:trial )?reel (?:was |has been |is now )?)?shared (?:to|with) everyone[.!]?$/i.test(
        clean(e.innerText),
      ),
  )
)
  return "verified";
const inverse = new Map([
  ["Turn off commenting", "Turn on commenting"],
  ["Turn on commenting", "Turn off commenting"],
  ["Pin to your profile", "Unpin from your profile"],
  ["Unpin from your profile", "Pin to your profile"],
  ["Hide like count to others", "Unhide like count to others"],
  ["Unhide like count to others", "Hide like count to others"],
]);
if (
  valid() &&
  own() &&
  inverse.has(req.label) &&
  targets().some((b) => label(b) === inverse.get(req.label))
)
  return "verified";
return "attempted";
