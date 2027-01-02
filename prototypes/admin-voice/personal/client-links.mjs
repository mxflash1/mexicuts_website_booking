import { createHash } from "node:crypto";
import { mobile } from "./service.mjs";

// Owner-only metadata, keyed by the same users document ID as Admin. No
// messages, provider routing secrets or changes to booking/account ownership.
const key = (s) =>
  String(s || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
const channels = ["iMessage", "Instagram", "TikTok"];
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const problem = (message) => {
  throw Object.assign(Error(message), { publicMessage: message });
};
function contact(platform, value) {
  if (!channels.includes(platform) || typeof value !== "string")
    problem("Choose a messaging platform.");
  const raw = value.trim();
  if (platform === "iMessage") {
    const n = /^\+?[0-9 ()-]+$/.test(raw) && mobile(raw);
    if (!n) problem("Enter an Australian mobile number.");
    return { platform, value: n };
  }
  const handle = raw.replace(/^@/, "").toLowerCase();
  if (
    !/^[a-z0-9._]{1,30}$/.test(handle) ||
    handle.endsWith(".") ||
    (platform === "TikTok" && handle.length > 24)
  )
    problem("Check the username. Enter a handle, without a profile link.");
  return { platform, value: "@" + handle };
}
const identity = (c) => c.platform + ":" + c.value;
function normalise(contacts) {
  if (!Array.isArray(contacts) || contacts.length > 30)
    problem("Check the contact list.");
  const list = contacts.map((c) => contact(c?.platform, c?.value));
  if (new Set(list.map(identity)).size !== list.length)
    problem("This contact is already listed.");
  return list;
}
function score(row, c) {
  if (row.platform === "iMessage") {
    const phone = mobile(row.name);
    if (!phone) return null;
    if (phone === c.phone) return [100, "Admin phone matches"];
    if (c.contacts.some((x) => x.platform === "iMessage" && x.value === phone))
      return [100, "Saved phone matches"];
    return null;
  }
  const name = key(row.name),
    parts = c.name.split(/\s+/).map(key).filter(Boolean);
  if (!name || !parts.length) return null;
  if (
    c.contacts.some(
      (x) =>
        x.platform === row.platform &&
        x.value === "@" + row.name.trim().replace(/^@/, "").toLowerCase(),
    )
  )
    return [95, "Saved username matches"];
  if (name === key(c.name)) return [90, "Full name matches"];
  if (name === parts[0] && name.length >= 3) return [45, "First name only"];
  if (parts.length >= 2 && parts[0].length >= 3 && parts.at(-1).length >= 3) {
    for (let i = 3; i <= Math.min(parts[0].length, name.length - 3); i++) {
      if (
        name.startsWith(parts[0].slice(0, i)) &&
        parts.at(-1).startsWith(name.slice(i))
      )
        return [60, "Similar username"];
    }
  }
  return null;
}
export function directory(docs, state = {}, queue) {
  const clients = docs
    .filter(
      (d) =>
        d.name?.trim() &&
        !d.admin &&
        !["rejected", "pending", "disabled"].includes(d.accountStatus),
    )
    .map((d) => ({
      id: d.id,
      name: d.name.trim(),
      phone: mobile(d.phone) || "",
      contacts: state.extra?.[d.id] || [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const index = new Map(clients.map((c) => [c.id, c]));
  const rows = [...queue.items, ...queue.archive].filter((r) =>
    channels.includes(r.platform),
  );
  const links = {},
    suggestions = {},
    declined = [];
  for (const r of rows) {
    const binding = state.links?.[r.conversation];
    if (
      binding &&
      index.has(binding.client) &&
      binding.platform === r.platform &&
      binding.name === r.name
    ) {
      links[r.conversation] = binding.client;
      continue;
    }
    const ignored = state.declined?.[r.conversation] || [];
    if (ignored.length) declined.push(r.conversation);
    const matches = clients
      .filter((c) => !ignored.includes(c.id))
      .flatMap((c) => {
        const hit = score(r, c);
        return hit ? [{ id: c.id, reason: hit[1], score: hit[0] }] : [];
      })
      .sort((a, b) => b.score - a.score);
    if (matches.length) suggestions[r.conversation] = matches.slice(0, 5);
  }
  return {
    clients,
    links,
    suggestions,
    declined,
    version: digest([
      state.revision || 0,
      clients,
      rows.map((r) => [r.conversation, r.platform, r.name]).sort(),
    ]),
  };
}
export function updateDirectory(docs, state, queue, input) {
  const current = directory(docs, state, queue);
  if (input.version !== current.version)
    problem("Contacts changed. Reopen the client and review again.");
  const declined = { ...state.declined };
  if (input.decision !== undefined) {
    const k = input.conversation;
    if (
      input.confirmed !== true ||
      typeof k !== "string" ||
      !/^[0-9a-f]{64}$/.test(k) ||
      current.links[k]
    )
      problem("Choose an unlinked conversation.");
    if (input.decision === "decline" && current.suggestions[k]?.length) {
      // Only suppress clients shown in this review. A future booking can
      // introduce a different client even if the display name is identical.
      declined[k] = [
        ...(declined[k] || []),
        ...current.suggestions[k].map((c) => c.id),
      ];
    } else if (input.decision === "restore" && current.declined.includes(k)) {
      delete declined[k];
    } else problem("These matches changed. Reopen the conversation.");
    return { ...state, declined, revision: (state.revision || 0) + 1 };
  }
  const client = current.clients.find((c) => c.id === input.client);
  if (!client || input.confirmed !== true)
    problem("Choose an existing Admin client and approve the changes.");
  const contacts = normalise(input.contacts);
  for (const entry of contacts) {
    if (entry.platform === "iMessage" && entry.value === client.phone)
      problem("This is already the client’s Admin number.");
    if (
      current.clients.some(
        (c) =>
          c.id !== client.id &&
          ((entry.platform === "iMessage" && entry.value === c.phone) ||
            c.contacts.some((x) => identity(x) === identity(entry))),
      )
    )
      problem(
        "This contact belongs to another client. Review that client first.",
      );
  }
  const links = { ...state.links },
    extra = { ...state.extra, [client.id]: contacts };
  if (!Array.isArray(input.changes) || input.changes.length > 100)
    problem("Check the selected conversations.");
  const processed = new Set();
  for (const change of input.changes) {
    const k = change.conversation;
    const rows = [...queue.items, ...queue.archive].filter(
      (r) => r.conversation === k,
    );
    if (
      typeof k !== "string" ||
      !/^([0-9a-f]{64})$/.test(k) ||
      rows.length !== 1 ||
      processed.has(k) ||
      !channels.includes(rows[0].platform)
    )
      problem("A conversation changed. Refresh and try again.");
    processed.add(k);
    const row = rows[0];
    if (change.link === true) {
      if (
        links[k] &&
        links[k].client !== client.id &&
        change.previous !== links[k].client
      )
        problem(
          "This chat is already linked. Review its current client first.",
        );
      delete declined[k];
      links[k] = { client: client.id, platform: row.platform, name: row.name };
    } else if (change.link === false && links[k]?.client === client.id)
      delete links[k];
    else problem("Check which client owns this conversation.");
  }
  return { revision: (state.revision || 0) + 1, extra, links, declined };
}
export function clientDirectory() {
  let cache, loading;
  const readUsers = async (db) =>
    (
      await db
        .collection("users")
        .select("name", "phone", "admin", "accountStatus")
        .get()
    ).docs.map((doc) => ({ ...doc.data(), id: doc.id }));
  const ref = (db) => db.doc("mexiSuitePrivate/inboxContacts");
  return {
    async read(db, queue, refresh = false) {
      if (refresh) {
        const [docs, snap] = await Promise.all([readUsers(db), ref(db).get()]);
        return directory(docs, snap.data() || {}, queue);
      }
      if (!cache || cache.expires < Date.now()) {
        loading ??= Promise.all([readUsers(db), ref(db).get()])
          .then(([docs, snap]) => ({
            docs,
            state: snap.data() || {},
            expires: Date.now() + 120000,
          }))
          .finally(() => {
            loading = null;
          });
        cache = await loading;
      }
      return directory(cache.docs, cache.state, queue);
    },
    async save(db, inbox, input) {
      const docs = await readUsers(db);
      const result = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref(db));
        const queue = inbox.queue();
        const next = updateDirectory(docs, snap.data() || {}, queue, input);
        if (input.decision === undefined) {
          const user = await tx.get(db.collection("users").doc(input.client));
          const record = user.data();
          const reviewed = docs.find((d) => d.id === input.client);
          if (
            !record ||
            record.admin ||
            record.name !== reviewed.name ||
            record.phone !== reviewed.phone ||
            record.accountStatus !== reviewed.accountStatus
          )
            problem("Admin client changed. Check the details again.");
        }
        tx.set(ref(db), next);
        return directory(docs, next, queue);
      });
      cache = null;
      return result;
    },
  };
}
