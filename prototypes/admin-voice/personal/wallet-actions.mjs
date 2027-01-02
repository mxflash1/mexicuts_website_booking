import { FieldValue } from "@google-cloud/firestore";
import { verified, unverified } from "./readback.mjs";

// Match functions/wallet/enrollment.js. No device token or Wallet message is returned.
export async function walletAction(db, p, uid) {
  const rows = (
    await db
      .collection("users")
      .select("name", "phone", "admin", "accountStatus")
      .get()
  ).docs.filter(
    (d) =>
      !d.data().admin &&
      p.target &&
      d.data().name?.trim().toLowerCase() === p.target.trim().toLowerCase(),
  );
  if (rows.length !== 1)
    return { message: "Give one exact Admin client name." };
  const user = rows[0],
    ref = db.doc("walletEnrollments/" + user.id),
    previous = await ref.get();
  const old = previous.data() || {},
    enabled = p.text === "on",
    name = user.data().name;
  if (p.kind === "walletStatus") {
    const [pass, settings, registrations] = await Promise.all([
      db.doc("walletPasses/" + user.id).get(),
      db.doc("settings/wallet").get(),
      db
        .collection("walletRegistrations")
        .where("clientId", "==", user.id)
        .get(),
    ]);
    let installed = false;
    for (const d of registrations.docs) {
      const id = d.data().deviceLibraryIdentifier;
      if (
        id &&
        !id.includes("/") &&
        (await db.doc("walletDevices/" + id).get()).data()?.pushToken?.trim()
      ) {
        installed = true;
        break;
      }
    }
    return {
      message: [
        name,
        old.enabled ? "Invitation on" : "Invitation off",
        installed ? "Registered" : "No reachable device",
        old.enabled && installed && pass.exists && settings.data()?.enabled
          ? "Wallet route"
          : "SMS route",
        "Last push: " + (pass.data()?.lastPushStatus || "none"),
      ].join(" · "),
    };
  }
  if (!["on", "off"].includes(p.text) || !uid.startsWith("jarvis:"))
    return { message: "Specify Wallet invitation on or off." };
  if (!!old.enabled === enabled)
    return { message: "Wallet invitation is already " + p.text + "." };
  return {
    message:
      "Turn Wallet invitation " +
      p.text +
      " for " +
      name +
      " (ending " +
      String(user.data().phone || "").slice(-4) +
      ")? " +
      (enabled
        ? "The client can enrol on their iPhone."
        : "Appointment notifications return to SMS."),
    confirmLabel: "Change invitation",
    run: async () => {
      await db.runTransaction(async (tx) => {
        const [account, now] = await Promise.all([
          tx.get(user.ref),
          tx.get(ref),
        ]);
        if (
          !account.exists ||
          !account.updateTime.isEqual(user.updateTime) ||
          now.exists !== previous.exists ||
          (now.exists && !now.updateTime.isEqual(previous.updateTime))
        )
          throw Error("Client or invitation changed. Review again.");
        tx.set(
          ref,
          {
            enabled,
            promptVersion: Number(old.promptVersion || 0) + (enabled ? 1 : 0),
            updatedBy: uid.slice(7),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      });
      return (await verified(ref, { enabled }))
        ? "Verified Wallet invitation " + p.text + "."
        : unverified;
    },
  };
}
