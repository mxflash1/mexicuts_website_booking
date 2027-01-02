import { isDeepStrictEqual } from "node:util";

export const unverified = "Save unverified. Check Admin before retrying.";
export async function verified(ref, fields) {
  try {
    const snap = await ref.get();
    if (fields === null) return snap.exists === false;
    if (!snap.exists) return false;
    const data = snap.data();
    return Object.entries(fields).every(([key, value]) =>
      ["paymentConfirmedAt", "linkedAt"].includes(key)
        ? !!data[key]?.toDate
        : isDeepStrictEqual(data[key], value),
    );
  } catch {
    return false;
  }
}
