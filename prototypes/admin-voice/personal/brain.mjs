import { readdir, open, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { join, relative, basename } from "node:path";
const roots = ["Projects"];
async function safe(root, file) {
  if (
    (await realpath(file)) !== file ||
    !roots.includes(relative(root, file).split("/")[0])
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
      await safe(root, file);
      const handle = await open(
        file,
        constants.O_RDONLY | constants.O_NOFOLLOW,
      );
      try {
        const stat = await handle.stat();
        if (stat.size > 1024 * 1024 || stat.nlink !== 1) continue;
        const body = await handle.readFile("utf8");
        yield {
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
  }
}
