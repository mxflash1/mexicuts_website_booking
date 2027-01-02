import {
  mkdir,
  readdir,
  realpath,
  lstat,
  writeFile,
  link,
  unlink,
} from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { brainPlan, readNote, roots, tags, vault } from "./brain.mjs";

const guideName =
  /\b(?:brain\.md|second brain (?:guide|infrastructure|structure|index|config(?:uration)?))\b/i;
const command =
  /^(?:list|show|read|create|move|rename) (?:a |the )?(?:vault|second brain) (?:folders?|notes?)\b/i;
const clean = (text) =>
  text
    .trim()
    .replace(/^(?:hey )?jarvis[, ]+/i, "")
    .replace(/^please /i, "");
export function vaultRequest(text) {
  const q = clean(text);
  return (
    command.test(q) ||
    (guideName.test(q) && !/^(research|search the web for) /i.test(q))
  );
}

function target(root, raw, note = false) {
  const parts = raw
    .trim()
    .split("/")
    .map((s) => s.trim());
  parts[0] = roots.find(
    (name) => name.toLowerCase() === parts[0].toLowerCase(),
  );
  if (
    !parts[0] ||
    (note && parts.length < 2) ||
    parts.some(
      (s) =>
        !s ||
        s.startsWith(".") ||
        /[\\:\x00-\x1f]|\.$/.test(s) ||
        /^(node_modules|build|dist|vendor|pods)$/i.test(s),
    )
  )
    throw Error(
      "Choose a path under Inbox, Notes or Projects without hidden or linked folders.",
    );
  if (note && !/\.md$/i.test(parts.at(-1))) parts[parts.length - 1] += ".md";
  return join(root, ...parts);
}
async function directory(path) {
  if ((await realpath(path)) !== path || !(await lstat(path)).isDirectory())
    throw Error("Use a real vault folder, not a link.");
}
async function vacant(path) {
  await directory(dirname(path));
  try {
    await lstat(path);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  throw Error("That name is already in use.");
}
function page(text, n) {
  const size = 1750,
    count = Math.max(1, Math.ceil(text.length / size));
  if (!Number.isInteger(n) || n < 1 || n > count)
    throw Error("Choose a page from 1 to " + count + ".");
  return {
    message:
      (count > 1 ? "Page " + n + " of " + count + "\n" : "") +
      text.slice((n - 1) * size, n * size),
  };
}
export async function vaultPlan(input, root = vault) {
  const q = clean(input);
  const reading = q.replace(/[?.!]+$/, "");
  const number = Number(reading.match(/ page (\d+)$/i)?.[1] ?? 1);
  const name = reading.replace(/ page \d+$/i, "");
  const list = name.match(
    /^(?:list|show|read) (?:the )?(?:vault|second brain) folders?(?: (?:in )?(.+))?$/i,
  );
  if (list) {
    const dir = list[1] ? target(root, list[1]) : root;
    await directory(dir);
    const rows = (await readdir(dir, { withFileTypes: true }))
      .flatMap((e) => {
        if (e.name.startsWith(".")) return [];
        if (
          dir === root &&
          ![...roots, "brain.md", "Calendar", "Reminders"].includes(e.name)
        )
          return [];
        if (e.isSymbolicLink()) return [e.name + " (external link)"];
        if (e.isDirectory())
          return [
            e.name +
              (/^(Calendar|Reminders)$/.test(e.name)
                ? " (Apple archive)"
                : "/"),
          ];
        return e.isFile() && /\.md$/i.test(e.name) ? [e.name] : [];
      })
      .sort();
    return page(rows.join("\n") || "Empty folder.", number);
  }
  const read = name.match(
    /^(?:read|show) (?:the )?(?:vault|second brain) note (.+)$/i,
  );
  if (read) {
    const note = await readNote(root, target(root, read[1], true));
    if (!note) throw Error("Note unavailable.");
    return page(note.body, number);
  }
  const create = q.match(
    /^create (?:a )?(?:vault|second brain) (folder|note) (.+?)(?::\s+([\s\S]+))?$/i,
  );
  const move = q.match(
    /^(?:move|rename) (?:the )?(?:vault|second brain) note (.+?) to (.+)$/i,
  );
  if (create || move) {
    const folder = create?.[1].toLowerCase() === "folder";
    const dest = target(root, move?.[2] ?? create[2], !folder);
    await vacant(dest);
    const label = relative(root, dest);
    if (move) {
      const src = target(root, move[1], true);
      const original = await readNote(root, src);
      if (!original) throw Error("Source unavailable.");
      return {
        message:
          "Move " +
          relative(root, src) +
          " to " +
          label +
          "? Existing links will not be rewritten.",
        confirmLabel: "Move note",
        run: async () => {
          await vacant(dest);
          if ((await readNote(root, src))?.body !== original.body)
            throw Error("Note changed. Ask again.");
          // Exclusive link prevents a newly created destination from being overwritten.
          await link(src, dest);
          const [a, b] = await Promise.all([lstat(src), lstat(dest)]);
          if (a.ino !== b.ino || a.nlink !== 2 || !a.isFile())
            throw Error("Move interrupted. Check both paths.");
          await unlink(src);
          return "Moved to " + label + ".";
        },
      };
    }
    if (folder && create[3]) throw Error("Give just the folder path.");
    const body = folder
      ? ""
      : "---\ntags: [" +
        tags(label + " " + (create[3] || "")) +
        "]\n---\n# " +
        basename(dest, ".md") +
        "\n\n" +
        (create[3] || "") +
        "\n";
    return {
      message: "Create " + label + "?" + (body ? "\n" + body : ""),
      confirmLabel: folder ? "Create folder" : "Create note",
      run: async () => {
        await vacant(dest);
        if (folder) await mkdir(dest, { mode: 0o700 });
        else await writeFile(dest, body, { mode: 0o600, flag: "wx" });
        return "Created " + label + ".";
      },
    };
  }
  const normalized = q.replace(guideName, "brain.md");
  const append = normalized.match(
    /^append (?:to )?(?:the )?brain\.md[:, ]+([\s\S]+)$/i,
  );
  const replace = normalized.match(
    /^replace ["“](.+?)["”] with ["“](.+?)["”] in (?:the )?brain\.md[.!]?$/i,
  );
  if (append || replace)
    return brainPlan(
      {
        kind: append ? "append" : "replace",
        title: "brain.md",
        before: replace?.[1],
        text: append?.[1] ?? replace[2],
      },
      root,
      true,
    );
  if (
    /^(?:edit|replace|update|change|append|delete|remove|write|add)\b/i.test(q)
  )
    throw Error(
      'Use Append to brain.md: text, or Replace "old" with "new" in brain.md.',
    );
  const guide = await readNote(root, join(root, "brain.md"));
  if (!guide) throw Error("Guide unavailable.");
  const sections = guide.body.split(/(?=^## )/m).slice(1);
  const section = name.match(
    /^(?:read|show) (?:the )?(?:brain\.md|second brain guide) section (.+)$/i,
  );
  if (section) {
    const hits = sections.filter((s) =>
      s.split("\n")[0].toLowerCase().includes(section[1].toLowerCase()),
    );
    if (hits.length !== 1) throw Error("Give one unique section heading.");
    return page(hits[0], number);
  }
  if (/^(?:read|show) (?:the )?(?:brain\.md|second brain guide)$/i.test(name))
    return page(guide.body, number);
  return page(
    "Second Brain · " +
      roots.join(", ") +
      " and brain.md are editable. Calendar and Reminders are historical Apple mirrors. Linked repositories are separate.\nGuide sections\n" +
      sections.map((s) => s.split("\n")[0].slice(3)).join("\n"),
    number,
  );
}
