import test from "node:test";
import assert from "node:assert/strict";
import {
  directory,
  updateDirectory,
  clientDirectory,
} from "./personal/client-links.mjs";
const users = [
  { id: "a", name: "Alex Martin", phone: "0400000001" },
  { id: "b", name: "Alex Avery", phone: "0400000002" },
  { id: "owner", name: "Alex", admin: true },
];
const rows = ["iMessage", "Instagram", "TikTok"].map((platform, i) => ({
  platform,
  conversation: String(i + 1).repeat(64),
  name: ["+61400000001", "Alex Martin", "Alex"][i],
  text: "Private test message",
}));
const q = { items: rows.slice(0, 2), archive: rows.slice(2) };
const request = (state = {}, client = "a") => ({
  client,
  confirmed: true,
  version: directory(users, state, q).version,
  contacts: [],
  changes: rows.map((r) => ({ conversation: r.conversation, link: true })),
});
test("suggest phones, full names and ambiguous first names without linking", () => {
  const d = directory(users, {}, q);
  assert.equal(d.clients.length, 2);
  assert.deepEqual(d.links, {});
  assert.deepEqual(
    rows.map((r) => d.suggestions[r.conversation].length),
    [1, 1, 2],
  );
  assert.deepEqual(
    rows.slice(0, 2).map((r) => d.suggestions[r.conversation][0].id),
    ["a", "a"],
  );
  assert.ok(!JSON.stringify(d).includes("Private test message"));
});
test("approve multiple channels, change client explicitly, unlink without changing any message", () => {
  const before = JSON.stringify(q);
  const state = updateDirectory(users, {}, q, request());
  assert.deepEqual(Object.values(directory(users, state, q).links), [
    "a",
    "a",
    "a",
  ]);
  assert.throws(() => updateDirectory(users, state, q, request()), /changed/);
  const move = request(state, "b");
  move.changes = move.changes.slice(2);
  assert.throws(() => updateDirectory(users, state, q, move), /already linked/);
  move.changes[0].previous = "a";
  const moved = updateDirectory(users, state, q, move);
  assert.equal(moved.links[rows[2].conversation].client, "b");
  const unlink = request(moved, "b");
  unlink.changes = [{ conversation: rows[2].conversation, link: false }];
  assert.equal(
    Object.keys(updateDirectory(users, moved, q, unlink).links).length,
    2,
  );
  assert.equal(JSON.stringify(q), before);
});
test("approval is required and changed or forged conversations are rejected", () => {
  for (const input of [
    { confirmed: false },
    { client: "owner" },
    { changes: [{ conversation: "bogus", link: true }] },
    { contacts: [{ platform: "SMS", value: "0400000000" }] },
  ])
    assert.throws(() =>
      updateDirectory(users, {}, q, { ...request(), ...input }),
    );
  const state = updateDirectory(users, {}, q, request());
  const changed = { items: [{ ...rows[0], name: "different" }], archive: [] };
  assert.deepEqual(directory(users, state, changed).links, {});
  assert.throws(
    () => updateDirectory(users, {}, changed, request()),
    /changed/,
  );
});
test("secondary phone and handles suggest future chats, never rewrite primary or automatically link", () => {
  const save = {
    ...request(),
    changes: [],
    contacts: [
      { platform: "iMessage", value: "04 0000 0003" },
      { platform: "TikTok", value: "@alex.m" },
    ],
  };
  const state = updateDirectory(users, {}, q, save);
  const fresh = {
    archive: [],
    items: [
      { ...rows[0], name: "+61400000003" },
      { ...rows[2], name: "alex.m" },
    ],
  };
  const d = directory(users, state, fresh);
  assert.deepEqual(d.links, {});
  assert.deepEqual(
    Object.values(d.suggestions).map((x) => x[0].id),
    ["a", "a"],
  );
  assert.equal(users[0].phone, "0400000001");
  assert.throws(
    () =>
      updateDirectory(users, state, q, {
        ...request(state, "b"),
        contacts: save.contacts,
      }),
    /another client/,
  );
});
test("transaction persists only contact metadata and refuses a stale second approval", async () => {
  let state;
  const db = {
    collection: () => ({
      select: () => ({
        get: async () => ({
          docs: users.map((u) => ({ id: u.id, data: () => u })),
        }),
      }),
      doc: (id) => id,
    }),
    doc: (path) => {
      assert.equal(path, "mexiSuitePrivate/inboxContacts");
      return "private";
    },
    runTransaction: async (fn) =>
      fn({
        get: async (id) => ({
          data: () =>
            id === "private" ? state : users.find((u) => u.id === id),
        }),
        set: (ref, value) => {
          assert.equal(ref, "private");
          state = value;
        },
      }),
  };
  const store = clientDirectory(),
    inbox = { queue: () => q };
  await store.save(db, inbox, request());
  assert.equal(Object.keys(state.links).length, 3);
  assert.ok(!JSON.stringify(state).includes("Private test message"));
  await assert.rejects(store.save(db, inbox, request()), /changed/);
});

test("no match hides reviewed suggestions only for this chat until restored", () => {
  const conversation = rows[2].conversation;
  const before = JSON.stringify(q);
  const decide = (state, decision) => ({
    conversation,
    decision,
    confirmed: true,
    version: directory(users, state, q).version,
  });
  const input = decide({}, "decline");
  const state = updateDirectory(users, {}, q, input);
  const d = directory(users, state, q);
  assert.deepEqual(d.declined, [conversation]);
  assert.equal(d.suggestions[conversation], undefined);
  assert.equal(d.suggestions[rows[1].conversation][0].id, "a");
  assert.deepEqual(d.links, {});
  assert.equal(JSON.stringify(q), before);
  assert.throws(() => updateDirectory(users, state, q, input), /changed/);
  assert.throws(
    () => updateDirectory(users, {}, q, { ...input, confirmed: false }),
    /unlinked/,
  );
  const later = directory(
    [...users, { id: "new", name: "Alex Smith" }],
    state,
    q,
  );
  assert.deepEqual(
    later.suggestions[conversation].map((x) => x.id),
    ["new"],
  );
  const restored = updateDirectory(users, state, q, decide(state, "restore"));
  assert.equal(
    directory(users, restored, q).suggestions[conversation].length,
    2,
  );
  const linked = updateDirectory(users, state, q, request(state));
  assert.deepEqual(linked.declined, {});
  assert.throws(
    () => updateDirectory(users, linked, q, decide(linked, "decline")),
    /unlinked/,
  );
});
