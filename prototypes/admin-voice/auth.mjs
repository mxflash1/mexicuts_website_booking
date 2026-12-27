import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
const require = createRequire(import.meta.url);
const { initializeApp, refreshToken } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { Firestore, FieldValue } = require("@google-cloud/firestore");
export async function connectAdmin(keyFile) {
  const credentials = JSON.parse(await readFile(keyFile, "utf8"));
  const app = initializeApp(
    { projectId: "mexicuts-booking", credential: refreshToken(credentials) },
    "voice-admin",
  );
  const auth = getAuth(app),
    db = new Firestore({ projectId: "mexicuts-booking", keyFilename: keyFile });
  return {
    db,
    serverTimestamp: () => FieldValue.serverTimestamp(),
    async verify(token, withClaims = false) {
      if (!token) throw Error("Sign in to MexiCuts Admin.");
      const decoded = await auth.verifyIdToken(token, true);
      if (decoded.admin !== true) throw Error("Admin access is required.");
      return withClaims ? decoded : decoded.uid;
    },
  };
}
