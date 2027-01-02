import { randomBytes } from "node:crypto";
import { open, realpath, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { join, extname } from "node:path";
import { vault } from "./brain.mjs";

const types = new Map(
  Object.entries({
    ".html": "text/html; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".pdf": "application/pdf",
  }),
);
const validId = /^\d{13}-[a-f0-9-]{36}$/;
const safeName = (name) =>
  typeof name === "string" &&
  /^[\w][\w .-]{0,100}$/.test(name) &&
  types.has(extname(name).toLowerCase());
const tokens = new Map();
export async function visuals(id, root = vault) {
  if (typeof id !== "string" || !validId.test(id)) throw Error("Unknown work");
  const dir = join(root, "Notes", "Jarvis Work", id);
  if ((await realpath(dir)) !== dir) throw Error("Linked folder");
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && safeName(e.name) && e.name !== "Cover.jpg")
    .map((e) => e.name)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .slice(0, 8);
}
function rank(n) {
  return /^(index|preview)\.html$/i.test(n) ? 0 : /\.html$/i.test(n) ? 1 : 2;
}
export async function issuePreview(id, root = vault) {
  const names = await visuals(id, root);
  for (const [k, v] of tokens) if (v.until < Date.now()) tokens.delete(k);
  return names.map((name) => {
    const key = randomBytes(24).toString("hex");
    if (tokens.size >= 128) tokens.delete(tokens.keys().next().value);
    tokens.set(key, { name, id, until: Date.now() + 600000, root });
    return { name, src: "/jarvis/preview/" + key };
  });
}
export async function previewFile(key) {
  const item = tokens.get(key);
  if (!item || item.until < Date.now()) throw Error("Expired");
  const { name, id, root } = item;
  const file = join(root, "Notes", "Jarvis Work", id, name);
  if ((await realpath(file)) !== file) throw Error("Linked file");
  const fd = await open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const s = await fd.stat();
    if (!s.isFile() || s.nlink !== 1 || s.size > 16000000)
      throw Error("Invalid file");
    return {
      bytes: await fd.readFile(),
      type: types.get(extname(name).toLowerCase()),
    };
  } finally {
    await fd.close();
  }
}
export async function findVisual(query, workId, root = vault) {
  const q = query
    .toLowerCase()
    .trim()
    .replace(
      /^(?:(?:hey )?jarvis[, ]+)?(?:(?:could|can|would) you )?(?:please )?/,
      "",
    )
    .replace(/[.!?]+$/, "");
  const target = q
    .match(
      /^(?:show|preview|open|display|bring up|pull up|let me see)(?: me)? (.+)$/,
    )?.[1]
    ?.replace(/^(?:the |my |your )/, "");
  if (!target) return;
  const current =
    /^(?:it|that|this|what (?:that|this|it) looks like|(?:latest |last |saved )?(?:visual |working )?preview|(?:last|latest) build)(?: visually| in jarvis| on screen)?$/.test(
      target,
    );
  const calendar =
    /^(?:(?:saved|jarvis|native|mexicuts|instagram|trial) )*reels? (?:calendar|schedule)(?: preview| in jarvis)?$/.test(
      target,
    );
  if (!calendar && !current && !safeName(target)) return;
  if (current && !workId && !/preview|last|latest/.test(target)) return;
  if (/^(?:https?:|www\.)/.test(target)) return;
  const base = join(root, "Notes", "Jarvis Work");
  if ((await realpath(base)) !== base) return;
  const ids = (await readdir(base))
    .filter((n) => validId.test(n))
    .sort()
    .reverse()
    .slice(0, 40);
  if (ids.includes(workId) && !/(latest|last)/.test(target))
    ids.unshift(workId);
  for (const id of new Set(ids)) {
    const files = await visuals(id, root).catch(() => []);
    const name = files.find((n) =>
      calendar
        ? /reels?[-_ ]*calendar.*\.html$/i.test(n)
        : current || n.toLowerCase() === target,
    );
    if (name) return { id, name };
  }
}
