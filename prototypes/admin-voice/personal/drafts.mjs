import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { tmpdir } from "node:os";

// Direct connector calls keep the approved payload out of a second model turn.
async function mailCall(tool, args) {
  if (
    ![
      "gmail.create_draft",
      "microsoft_outlook_email.draft_email",
      "gmail.search_emails",
      "microsoft_outlook_email.search_messages",
      "gmail.batch_modify_email",
      "microsoft_outlook_email.mark_email_read_state",
    ].includes(tool)
  )
    throw Error("Unsupported connector.");
  const child = spawn(
    process.env.MEXICUTS_CODEX_BIN || "codex",
    ["app-server", "-c", "features.apps=true"],
    {
      cwd: tmpdir(),
      stdio: ["pipe", "pipe", "ignore"],
      timeout: 45000,
    },
  );
  child.stdin.on("error", () => {});
  child.on("error", () => child.stdout.destroy());
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  let id = 0;
  async function call(method, params) {
    child.stdin.write(JSON.stringify({ method, params, id: ++id }) + "\n");
    while (true) {
      const { done, value } = await lines.next();
      if (done) throw Error("Disconnected");
      const msg = JSON.parse(value);
      if (msg.method && msg.id != null)
        throw Error("Connector requires interaction");
      if (msg.id !== id) continue;
      if (msg.error) throw Error("Connector unavailable");
      return msg.result;
    }
  }
  try {
    await call("initialize", {
      clientInfo: { name: "jarvis", version: "1.0" },
      capabilities: { experimentalApi: true },
    });
    const { thread } = await call("thread/start", {
      ephemeral: true,
      sandbox: "read-only",
      approvalPolicy: "never",
    });
    const result = await call("mcpServer/tool/call", {
      threadId: thread.id,
      server: "codex_apps",
      tool,
      arguments: args,
    });
    if (result.isError || !(result.structuredContent || result.content?.length))
      throw Error();
    return result.structuredContent;
  } catch {
    throw Error(
      "Could not verify the mailbox request. Check the mailbox before retrying.",
    );
  } finally {
    child.kill();
  }
}

export function draftPlan(
  { provider, to, subject, text },
  request,
  save = mailCall,
) {
  const gmail = provider === "gmail";
  if (
    (!gmail && provider !== "outlook") ||
    !new RegExp("\\b" + provider + "\\b", "i").test(request) ||
    typeof to !== "string" ||
    !/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(to) ||
    !request
      .toLowerCase()
      .match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi)
      ?.includes(to.toLowerCase()) ||
    typeof subject !== "string" ||
    !subject.trim() ||
    /[\r\n]/.test(subject) ||
    subject.length > 180 ||
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 1800
  )
    throw Error(
      "Name Gmail or Outlook, the recipient address and the draft content.",
    );
  return {
    message:
      "Save an unsent " +
      provider +
      " draft to " +
      to +
      "?\nSubject: " +
      subject +
      "\n" +
      text,
    confirmLabel: "Save draft",
    run: async () => {
      if (gmail)
        await save("gmail.create_draft", {
          to,
          subject,
          payload: { mime_type: "text/plain", body: { content: text } },
        });
      else
        await save("microsoft_outlook_email.draft_email", {
          to: [{ email: to }],
          subject,
          text_content: text,
        });
      return "Draft saved in " + provider + ". Nothing sent.";
    },
  };
}

// Resolve a single recent message locally. Neither its body nor its ID goes to the model.
export async function readStatePlan(provider, subject, state, call = mailCall) {
  const gmail = provider === "gmail";
  const read = state === "read";
  if (
    (!gmail && provider !== "outlook") ||
    (!read && state !== "unread") ||
    !subject.trim() ||
    subject.length > 200
  )
    throw Error("Give the mailbox, subject and desired read state.");
  const recent = async () => {
    const rows = gmail
      ? (
          await call("gmail.search_emails", {
            query: "in:inbox newer_than:2d",
            max_results: 25,
          })
        ).emails
      : (
          await call("microsoft_outlook_email.search_messages", {
            query:
              "received>=" +
              new Date(Date.now() - 48 * 3600000).toISOString().slice(0, 10),
            size: 25,
          })
        ).results;
    const matches = rows.filter(
      (m) =>
        !m.isDraft &&
        m.subject?.trim().toLowerCase() === subject.trim().toLowerCase(),
    );
    if (matches.length !== 1 || !matches[0].id)
      throw Error(
        "I need one exact subject in the most recent 25 messages from the last two days.",
      );
    const m = matches[0];
    return {
      id: m.id,
      subject: m.subject,
      read: gmail ? m.is_read : m.isRead,
      sender: gmail ? m.from_ : m.sender?.emailAddress?.address,
      date: gmail ? m.email_ts : m.receivedDateTime,
    };
  };
  const target = await recent();
  if (target.read === read)
    return { message: "That message is already " + state + "." };
  return {
    message:
      "Mark as " +
      state +
      " in " +
      provider +
      "? " +
      target.subject +
      " · " +
      target.sender +
      " · " +
      target.date,
    confirmLabel: "Mark " + state,
    run: async () => {
      if (JSON.stringify(await recent()) !== JSON.stringify(target))
        throw Error("Message changed. Ask again.");
      if (gmail)
        await call("gmail.batch_modify_email", {
          message_ids: [target.id],
          add_labels: read ? [] : ["UNREAD"],
          remove_labels: read ? ["UNREAD"] : [],
        });
      else
        await call("microsoft_outlook_email.mark_email_read_state", {
          message_id: target.id,
          is_read: read,
        });
      const saved = await recent();
      if (saved.id !== target.id || saved.read !== read)
        throw Error("Change unverified. Check the mailbox.");
      return "Marked " + target.subject + " as " + state + ".";
    },
  };
}
