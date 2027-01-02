import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const python = join(homedir(), ".local/share/mexicuts-voice/stt/bin/python");
const script = fileURLToPath(new URL("./transcribe.py", import.meta.url));
let running = false;
let worker;
export function warmTranscriber() {
  if (!worker) {
    const child = spawn(python, ["-u", script], {
      stdio: ["pipe", "pipe", "ignore"],
    });
    const lines = createInterface({ input: child.stdout });
    const instance = (worker = { child, lines });
    const lost = () => {
      if (worker === instance) worker = undefined;
      instance.pending?.(Error("Speech worker stopped"));
    };
    child.on("error", lost);
    child.on("exit", lost);
    child.stdin.on("error", lost);
    lines.on("line", (line) => {
      try {
        const result = JSON.parse(line);
        if (typeof result.text !== "string") throw Error("Missing transcript");
        instance.pending?.(null, result.text);
      } catch (error) {
        instance.pending?.(error);
      }
    });
  }
  return worker;
}
function decode(pcm) {
  const active = warmTranscriber();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => active.pending?.(Error("Speech timeout")),
      22000,
    );
    active.pending = (error, text) => {
      clearTimeout(timer);
      active.pending = null;
      if (error) {
        if (worker === active) worker = undefined;
        active.child.kill();
        reject(error);
      } else {
        resolve(text);
      }
    };
    const header = Buffer.alloc(4);
    header.writeUInt32LE(pcm.length);
    active.child.stdin.write(Buffer.concat([header, pcm]));
  });
}
export async function transcription(req, run = decode) {
  if (req.headers["content-type"] !== "application/octet-stream")
    return [415, { error: "Expected microphone audio." }];
  if (running)
    return [409, { error: "Still transcribing. Try again in a moment." }];
  running = true;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32 * 32000)
        return [413, { error: "Please speak for under 30 seconds." }];
      chunks.push(chunk);
    }
    if (size < 6400 || size % 2)
      return [400, { error: "Recording too short. Tap and speak again." }];
    const text = await run(Buffer.concat(chunks));
    return text && text.length <= 2000
      ? [200, { text }]
      : [422, { error: "I couldn’t hear words. Tap and speak again." }];
  } catch {
    return [
      503,
      { error: "Local transcription unavailable. Use the message button." },
    ];
  } finally {
    running = false;
  }
}
