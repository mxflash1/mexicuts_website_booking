import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
const root = path.dirname(fileURLToPath(import.meta.url));
export function createLocalVoice() {
  let child,
    ready = false,
    pending = null,
    sequence = 0;
  const start = () => {
    if (child) return;
    const python =
      process.env.MEXICUTS_TTS_PYTHON ||
      path.join(os.homedir(), ".local/share/mexicuts-voice/venv/bin/python");
    child = spawn(python, ["-u", path.join(root, "tts.py")], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const fail = () => {
      ready = false;
      child = null;
      if (pending) {
        clearTimeout(pending.timer);
        pending.reject(
          Error(
            "Local voice unavailable. Restart the helper after installing Kokoro.",
          ),
        );
        pending = null;
      }
    };
    child.on("error", fail);
    child.on("exit", fail);
    child.stdin.on("error", () => {});
    child.stderr.on("data", () => {});
    createInterface({ input: child.stdout }).on("line", (line) => {
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.ready) {
        ready = true;
        console.log("Local Kokoro voice ready.");
      }
      if (pending && msg.id === pending.id) {
        const p = pending;
        pending = null;
        clearTimeout(p.timer);
        msg.audio
          ? p.resolve(Buffer.from(msg.audio, "base64"))
          : p.reject(Error("Local voice could not generate this reply."));
      }
    });
  };
  start();
  return {
    status: () => (ready ? "ready" : "warming"),
    generate(text, personal = false) {
      if (!child) start();
      if (!ready)
        throw Error("Local voice is warming up. Please try again in a moment.");
      if (pending)
        throw Error(
          "Local voice is still finishing a reply. Please try again.",
        );
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        pending = {
          id,
          resolve,
          reject,
          timer: setTimeout(() => {
            const process = child;
            pending = null;
            ready = false;
            child = null;
            process?.kill();
            reject(Error("Local voice timed out. Please try again."));
          }, 45000),
        };
        child.stdin.write(JSON.stringify({ id, text, personal }) + "\n");
      });
    },
    close() {
      child?.kill();
    },
  };
}
