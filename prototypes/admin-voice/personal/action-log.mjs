import { appendFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// No executable IDs, request text, recipients or provider payloads on disk.
export function actionLog(file) {
  return async (id, phase) => {
    const receipt = createHash("sha256").update(id).digest("hex");
    await appendFile(
      file,
      JSON.stringify({ receipt, phase, at: Date.now() }) + "\n",
      { mode: 0o600, flush: true },
    );
    return receipt.slice(0, 12);
  };
}
