import {
  readdir,
  open,
  realpath,
  writeFile,
  rename,
  unlink,
  lstat,
} from "node:fs/promises";
import { constants } from "node:fs";
import { join, relative, basename } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { brisbaneDate } from "../model.mjs";
export const vault = join(
  homedir(),
  "Desktop/Coding/second brain/second brain",
);
export const roots = ["Inbox", "Notes", "Projects"];
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
async function safe(root, file) {
  if (
    (await realpath(file)) !== file ||
    (file !== join(root, "brain.md") &&
      !roots.includes(relative(root, file).split("/")[0]))
  )
    throw Error("Note path unavailable.");
}
export async function* notes(root, dir, descend = () => true) {
  const entries = await readdir(dir, { withFileTypes: true }).catch((e) => {
    if (e.code === "ENOENT") return [];
    throw e;
  });
  for (const entry of entries) {
    if (
      entry.name.startsWith(".") ||
      ["node_modules", "build", "dist", "vendor", "Pods"].includes(entry.name)
    )
      continue;
    const file = join(dir, entry.name);
    if (entry.isDirectory() && descend(file)) yield* notes(root, file, descend);
    else if (entry.isFile() && /\.md$/i.test(entry.name)) {
      const note = await readNote(root, file);
      if (note) yield note;
    }
  }
}
export async function readNote(root, file) {
  await safe(root, file);
  if (!(await lstat(file)).isFile())
    throw Error("Use a regular Markdown note.");
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (stat.size > 1024 * 1024 || stat.nlink !== 1) return null;
    const body = await handle.readFile("utf8");
    return {
      file,
      body,
      mtime: stat.mtimeMs,
      name: basename(file, ".md"),
      heading: body.match(/^# (.+)$/m)?.[1] || "",
    };
  } finally {
    await handle.close();
  }
}
export function tags(text) {
  const list = [];
  for (const [pattern, tag] of [
    [/mexi\s*cuts|barber|haircut|booking/i, "mexi-cuts"],
    [/football|gym|training/i, "fitness"],
    [/school|\bexams?\b|homework/i, "school"],
    [/recruitment|scholarship/i, "recruitment"],
    [/reel|video|instagram|tiktok/i, "content"],
    [/coding|software|github|codebase/i, "code"],
  ])
    if (pattern.test(text)) list.push(tag);
  return list.length ? list.join(", ") : "personal";
}
export async function brainPlan(
  { kind, title, text, before },
  root = vault,
  allowGuide = false,
) {
  await safe(root, join(root, "Inbox"));
  const day = brisbaneDate();
  if (kind === "capture") {
    if (!text.trim() || text.length > 2000)
      throw Error("Tell me what to remember.");
    const name =
      text
        .replace(/[^\p{L}\p{N} ]/gu, " ")
        .trim()
        .slice(0, 60) || "Note";
    const filename = day + " " + name + " " + randomUUID().slice(0, 8) + ".md";
    return {
      message: "Save to Second Brain? " + text,
      confirmLabel: "Save note",
      run: async () => {
        await safe(root, join(root, "Inbox"));
        await writeFile(
          join(root, "Inbox", filename),
          "---\ntags: [" +
            tags(text) +
            "]\n---\n# " +
            name +
            "\n\n" +
            text +
            "\n\n---\nSource: Jarvis\nCaptured: " +
            new Date().toISOString() +
            "\n",
          { flag: "wx", mode: 0o600 },
        );
        return "Saved to Inbox as " + filename;
      },
    };
  }
  const query = normalize(title);
  if (!query) throw Error("Give me a note title or a search phrase.");
  const matches = [];
  if (
    allowGuide &&
    title === "brain.md" &&
    ["append", "replace"].includes(kind)
  ) {
    const guide = await readNote(root, join(root, "brain.md"));
    if (!guide) throw Error("Guide unavailable.");
    matches.push(guide);
  } else
    for (const folder of roots) {
      const dir = join(root, folder);
      await safe(root, dir);
      for await (const n of notes(root, dir)) {
        const exact = [n.name, n.heading].some((s) => normalize(s) === query);
        const heading = normalize(n.name + " " + n.heading);
        if (["append", "replace"].includes(kind) && !exact) continue;
        const lines = n.body
          .split("\n")
          .filter(
            (s) => s.trim() && !/^(---|tags:|# |Source:|Captured:)/.test(s),
          );
        const match = lines.findLast((s) => normalize(s).includes(query));
        if (!match && !heading.includes(query)) continue;
        matches.push({
          ...n,
          score: exact ? 3 : heading.includes(query) ? 2 : 1,
          excerpt: (match || lines.at(-1) || "").slice(0, 360),
        });
      }
    }
  if (kind === "replace") {
    if (
      matches.length !== 1 ||
      typeof before !== "string" ||
      !before.trim() ||
      before.length > 1800 ||
      !text.trim() ||
      text.length > 1800 ||
      before === text
    )
      throw Error("Give one exact note, old phrase and replacement.");
    const n = matches[0];
    const at = n.body.indexOf(before);
    const front =
      n.body.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/)?.[0] || "";
    if (
      at < front.length ||
      n.body.lastIndexOf(before) !== at ||
      (n.body.startsWith("---") && !front)
    )
      throw Error(
        "Use a unique phrase in the note body, outside the metadata.",
      );
    const updated =
      n.body.slice(0, at) + text + n.body.slice(at + before.length);
    return {
      message:
        "Edit " +
        relative(root, n.file) +
        "?\nFrom: " +
        before +
        "\nTo: " +
        text,
      confirmLabel: "Replace text",
      run: async () => {
        await safe(root, n.file);
        const tmp = n.file + "." + randomUUID() + ".tmp";
        const f = await open(n.file, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const info = await f.stat();
          if (info.nlink !== 1 || (await f.readFile("utf8")) !== n.body)
            throw Error("Note changed. Ask again.");
          await writeFile(tmp, updated, {
            flag: "wx",
            mode: info.mode & 0o777,
          });
          await safe(root, n.file);
          const current = await lstat(n.file);
          if (
            current.ino !== info.ino ||
            current.ctimeMs !== info.ctimeMs ||
            current.nlink !== 1
          )
            throw Error("Note changed. Ask again.");
          await rename(tmp, n.file);
        } finally {
          await f.close();
          await unlink(tmp).catch(() => {});
        }
        return "Updated " + n.name + ".";
      },
    };
  }
  if (kind === "append") {
    if (matches.length !== 1 || !text.trim())
      throw Error(
        "Give me one unique, exact note title and the text to append.",
      );
    const n = matches[0];
    return {
      message: "Append to " + relative(root, n.file) + "? " + text,
      confirmLabel: "Append note",
      run: async () => {
        await safe(root, n.file);
        const f = await open(
          n.file,
          constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW,
        );
        try {
          if (
            (await f.stat()).nlink !== 1 ||
            (await f.readFile("utf8")) !== n.body
          )
            throw Error("Note changed. Ask again.");
          await f.appendFile("\n- " + day + " — " + text + "\n");
        } finally {
          await f.close();
        }
        return "Added to " + n.name + ".";
      },
    };
  }
  matches.sort((a, b) => b.score - a.score || b.mtime - a.mtime);
  return {
    message:
      matches
        .slice(0, 4)
        .map((n) => (n.heading || n.name) + " — " + n.excerpt)
        .join("\n") || "No matching notes in Inbox, Notes or Projects.",
  };
}
