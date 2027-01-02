import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

export async function homeInbox(request) {
  const root = join(homedir(), ".local/share/mexicuts-voice/inbox");
  await mkdir(root, { recursive: true, mode: 0o700 });
  const id = join(root, randomUUID());
  // Video loading and the second Insights panel can outlast the inbox timeout.
  const post =
    request.platform === "Instagram" &&
    ["inspectPost", "applyPost"].includes(request.op);
  const expires = Date.now() + (post ? 35000 : 18000);
  try {
    await writeFile(
      id + ".tmp",
      JSON.stringify({ ...request, expires: expires / 1000 }),
      { mode: 0o600, flag: "wx" },
    );
    await rename(id + ".tmp", id + ".request");
    await promisify(execFile)(
      "/usr/bin/open",
      ["-g", join(homedir(), "Applications/Jarvis Inbox.app")],
      { timeout: 4000 },
    );
    while (Date.now() < expires) {
      try {
        return await readFile(id + ".reply", "utf8");
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      await wait(80);
    }
  } catch {
  } finally {
    await Promise.all(
      [".tmp", ".request", ".reply"].map((ext) =>
        rm(id + ext, { force: true }),
      ),
    );
  }
  return "Check Jarvis Inbox and any permission prompts on the home server before retrying.";
}

export async function inboxPlan(text, enabled, invoke = homeInbox) {
  const q = text
    .trim()
    .replace(/^(?:hey )?jarvis[, ]+/i, "")
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/i, "");
  const target = q.split(/:| saying /i)[0];
  const platform = /\bi[ -]?messages?\b/i.test(target)
    ? "iMessage"
    : /\binstagram\b/i.test(target)
      ? "Instagram"
      : /\btik[ -]?tok\b/i.test(target)
        ? "TikTok"
        : null;
  if (
    !platform ||
    (platform !== "iMessage" &&
      !/\b(?:dms?|direct messages?|messages?|inbox|reply|connect)\b/i.test(
        target,
      ) &&
      !/^draft (?:instagram|tik[ -]?tok)[:]/i.test(q))
  )
    return null;
  const result = (message) => ({ message, privateMessage: true });
  if (!enabled)
    return result("Open the updated Jarvis chat to view private messages.");
  const command = q.replace(/[?.!]+$/, "");
  if (
    /^(connect|open|read|show|check|list)(?: me)? (?:my |the )?(?:recent |latest |last )?(?:i[ -]?messages?|instagram|tik[ -]?tok)(?: (?:dms?|direct messages?|messages?|inbox))?$/i.test(
      command,
    )
  ) {
    return result(
      await invoke({
        platform,
        op: /^(open|connect)/i.test(q) ? "connect" : "read",
      }),
    );
  }
  if (platform === "iMessage") {
    const m = q.match(
      /^(?:send (?:an? )?)?i[ -]?message (?:to )?(\+[1-9][\d ()-]{6,23}|[a-z\d._%+-]+@[a-z\d.-]+\.[a-z]{2,})(?::| saying )\s*([\s\S]+)$/i,
    );
    if (m) {
      const to = m[1].includes("@") ? m[1] : m[1].replace(/[ ()-]/g, "");
      const body = m[2].trim();
      if (
        (to.includes("@") || /^\+[1-9]\d{6,14}$/.test(to)) &&
        body &&
        !/[\x00\u202a-\u202e\u2066-\u2069]/.test(body)
      ) {
        return {
          ...result("Send iMessage to " + to + "?\n\n" + body),
          confirmLabel: "Send iMessage",
          run: () => invoke({ platform, op: "send", to, body }),
        };
      }
    }
    return result(
      "Try “Read my iMessages” or “Send iMessage to +61412345678: your text”. Use a full international number or email.",
    );
  }
  const draft = q.match(
    /^(?:draft(?: a)?(?: reply)? (?:on )?|reply (?:on )?)(instagram|tik[ -]?tok)(?: dm)?(?::| saying )\s*(.+)$/i,
  );
  if (draft)
    return result(
      await invoke({ platform, op: "draft", body: draft[2].trim() }),
    );
  return result(
    "Select a thread on the home server, then ask “Read my " +
      platform +
      " DMs” or “Draft " +
      platform +
      " DM: your text”.",
  );
}
