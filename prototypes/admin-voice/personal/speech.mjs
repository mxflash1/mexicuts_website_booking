import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execute = promisify(execFile);
const voice = "wiF43F1vngB3iRFsbWhJ";
async function keychain() {
  const { stdout } = await execute(
    "/usr/bin/security",
    [
      "find-generic-password",
      "-s",
      "com.mexicuts.elevenlabs",
      "-a",
      "mexiserver",
      "-w",
    ],
    { timeout: 1500 },
  );
  return stdout.trim();
}
export function personalSpeech({ key = keychain, send = fetch } = {}) {
  const cache = new Map();
  let retryAt = 0;
  async function generate(text) {
    const token = await key();
    if (!token) throw Error("Voice key unavailable");
    const r = await send(
      "https://api.elevenlabs.io/v1/text-to-speech/" +
        voice +
        "?output_format=mp3_44100_128",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(6500),
        headers: { "xi-api-key": token, "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          model_id: "eleven_flash_v2_5",
          voice_settings: {
            stability: 0.41,
            similarity_boost: 0.78,
            speed: 1.02,
          },
        }),
      },
    );
    if (!r.ok || !r.headers.get("content-type")?.startsWith("audio/"))
      throw Error("Voice unavailable");
    const data = Buffer.from(await r.arrayBuffer());
    if (data.length < 256) throw Error("Empty speech");
    return data;
  }
  return async (text, { ephemeral = false } = {}) => {
    if (
      text.length > 2500 ||
      /\b(?:password|passcode|verification code|api key|one.time code)\b|@|(?:\d[ -]?){8}/i.test(
        text,
      )
    )
      return null;
    if (!ephemeral && cache.has(text)) return cache.get(text);
    if (Date.now() < retryAt) return null;
    const request = generate(text).catch(() => {
      cache.delete(text);
      retryAt = Date.now() + 20000;
      return null;
    });
    if (ephemeral) return request;
    cache.set(text, request);
    if (cache.size > 48) cache.delete(cache.keys().next().value);
    return request;
  };
}
