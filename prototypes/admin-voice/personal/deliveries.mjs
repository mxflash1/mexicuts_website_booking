import { randomUUID } from "node:crypto";
import {
  mkdir,
  readdir,
  realpath,
  writeFile,
  readFile,
  rename,
  rm,
  open,
} from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { readNote, vault } from "./brain.mjs";

const validId = /^\d{13}-[a-f0-9-]{36}$/;
const motion = join(homedir(), "Desktop/mexicuts/Local Motion");
export const sources = [
  ["2027-01-04", "Monday", "How Short Is a Number One"],
  ["2027-01-06", "Wednesday", "The Hotter Blast"],
  ["2027-01-08", "Friday", "Where Is the Grey"],
];
async function checked(dir) {
  if ((await realpath(dir)) !== dir)
    throw Error("Check your Jarvis Work folder.");
  return dir;
}
async function base(root) {
  const parent = await checked(join(root, "Notes"));
  const folder = join(parent, "Jarvis Work");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  return checked(folder);
}
export async function deliveries(root = vault) {
  const folder = await base(root),
    items = [];
  for (const id of (await readdir(folder))
    .filter((x) => validId.test(x))
    .sort()
    .reverse()) {
    const note = await readNote(root, join(folder, id, "Review.json")).catch(
      () => null,
    );
    if (!note) continue;
    try {
      const { day, title, source } = JSON.parse(note.body);
      if (typeof title === "string" && /^\d{4}-\d\d-\d\d$/.test(day))
        items.push({ id, title, day, source });
    } catch {}
  }
  return items;
}
export async function pinWork(path, title, day, root = vault, source) {
  const id = path.split("/").at(-1);
  if (!validId.test(id) || !/^\d{4}-\d\d-\d\d$/.test(day))
    throw Error("Choose a saved item and a date.");
  const dir = await checked(join(await base(root), id));
  if (!(await readNote(root, join(dir, "Overview.md"))))
    throw Error("Saved work missing.");
  const temp = join(dir, "." + randomUUID());
  await writeFile(temp, JSON.stringify({ title, day, source }), {
    flag: "wx",
    mode: 0o600,
  });
  await rename(temp, join(dir, "Review.json"));
  return { id, title, day, source };
}
export async function reviewVideo(id, root = vault) {
  if (!validId.test(id)) throw Error("Unknown review.");
  const file = await checked(join(await base(root), id, "Reel.mp4"));
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 100 * 1024 * 1024)
      throw Error("Invalid video.");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}
async function render(index, dir) {
  await promisify(execFile)(
    join(motion, ".venv/bin/python"),
    [
      "-I",
      fileURLToPath(new URL("./review-cut.py", import.meta.url)),
      String(index),
      join(dir, "Reel.mp4"),
    ],
    { timeout: 180000 },
  );
}
const inFlight = new Map();
export async function makeCut(
  index,
  day,
  { root = vault, produce = render, assets = join(motion, "Jan04") } = {},
) {
  const [source, weekday, title] = sources[index];
  const key = [root, source, day].join("|");
  if (inFlight.has(key)) return inFlight.get(key);
  const job = (async () => {
    const folder = await base(root);
    const prior = (await deliveries(root)).find(
      (x) => x.source === source && x.day === day,
    );
    if (prior) {
      await checked(join(folder, prior.id, "Reel.mp4"));
      return prior;
    }
    const id = Date.now() + "-" + randomUUID(),
      tmp = join(folder, ".render-" + id);
    await mkdir(tmp, { mode: 0o700 });
    try {
      await produce(index, tmp);
      const caption = await readFile(
        join(assets, weekday, "Caption.txt"),
        "utf8",
      );
      const review = { title: title + " · Test cut", day, source };
      await writeFile(
        join(tmp, "Overview.md"),
        "---\ntags: [mexi-cuts, content, video, instagram]\n---\n# " +
          review.title +
          "\n\nPrivate review for " +
          day +
          ". Alternate opening using the approved " +
          weekday +
          " project and its original audio.\n\n## Result\n[Watch the Reel](./Reel.mp4)\n\n" +
          caption,
        { mode: 0o600 },
      );
      await writeFile(join(tmp, "Review.json"), JSON.stringify(review), {
        mode: 0o600,
      });
      await rename(tmp, join(folder, id));
      return { id, ...review };
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  })();
  inFlight.set(key, job);
  try {
    return await job;
  } finally {
    inFlight.delete(key);
  }
}
