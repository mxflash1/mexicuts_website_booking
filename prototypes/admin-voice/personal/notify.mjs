import { connect } from "node:http2";
import { sign, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
const folder = join(homedir(), ".local/share/mexicuts-voice/personal");
const keyId = "5A5XV58WYA",
  jarvisTopic = "au.mexicuts.jarvis",
  suiteTopic = "au.mexicuts.companion";
const encode = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
let token,
  issued = 0;
function bearer() {
  const now = Math.floor(Date.now() / 1000);
  if (!token || now - issued >= 3000) {
    const key = readFileSync(
      join(homedir(), ".config/mexicuts/AuthKey_" + keyId + ".p8"),
    );
    const data =
      encode({ alg: "ES256", kid: keyId }) +
      "." +
      encode({ iss: "G3AXWXAN8F", iat: now });
    token =
      data +
      "." +
      sign("sha256", Buffer.from(data), {
        key,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url");
    issued = now;
  }
  return token;
}
export function payload(kind, body) {
  if (kind === "voip")
    return { aps: {}, uuid: randomUUID(), created: Date.now() };
  return {
    aps: {
      alert: { title: "Jarvis", body },
      sound: "default",
      "thread-id": "jarvis-help",
    },
  };
}
async function deliver(device, kind, data, topic) {
  const headers = {
    ":method": "POST",
    ":path": "/3/device/" + device,
    authorization: "bearer " + bearer(),
    "apns-push-type": kind,
    "apns-topic": topic + (kind === "voip" ? ".voip" : ""),
    "apns-priority": "10",
    "apns-expiration":
      kind === "voip" ? "0" : String(Math.floor(Date.now() / 1000) + 1800),
  };
  return new Promise((resolve) => {
    const session = connect("https://api.sandbox.push.apple.com");
    const timer = setTimeout(() => finish(0), 8000);
    function finish(status) {
      clearTimeout(timer);
      session.destroy();
      resolve(status);
    }
    session.on("error", () => finish(0));
    const request = session.request(headers);
    request.on("error", () => finish(0));
    request.on("response", (h) => finish(h[":status"]));
    request.end(JSON.stringify(data));
  });
}
export function nativeAlerts(dir = folder, send = deliver) {
  const file = join(dir, "iphone.json");
  let devices = {};
  try {
    devices = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  function save() {
    writeFileSync(file + ".tmp", JSON.stringify(devices), { mode: 0o600 });
    renameSync(file + ".tmp", file);
  }
  return {
    registered(kind) {
      return Boolean(devices.suite?.[kind] || devices[kind]);
    },
    socialReady() {
      return (
        !!devices.suite?.voip || (devices.social === true && !!devices.voip)
      );
    },
    callsReady() {
      return !!devices.suite?.voip && devices.suite.cutCalls === true;
    },
    register({ kind, token, social, suite, cutCalls }) {
      if (
        !["alert", "voip"].includes(kind) ||
        typeof token !== "string" ||
        !/^([a-f0-9]{2}){32,128}$/.test(token)
      )
        throw Error("Invalid registration.");
      const target = suite === true ? (devices.suite ??= {}) : devices;
      if (kind === "voip") target.social = social === true;
      if (suite && kind === "voip") target.cutCalls = cutCalls === true;
      target[kind] = token;
      save();
      return { registered: true };
    },
    async post(kind, body, socialId, {suiteOnly = false} = {}) {
      if (!["alert", "voip"].includes(kind)) return false;
      const suite = !!devices.suite?.[kind];
      if (suiteOnly && !suite) return false;
      const target = suite ? devices.suite : devices;
      const device = target[kind];
      if (!device) return false;
      const content = payload(kind, body);
      if (suite && kind === "alert") content.aps.alert.title = "MexiSuite";
      const status = await send(
        device,
        kind,
        {
          ...content,
          ...(suite && (socialId || body?.startsWith("New MexiCuts text"))
            ? { suiteInbox: true }
            : {}),
          ...(socialId ? { socialId } : {}),
        },
        suite ? suiteTopic : jarvisTopic,
      ).catch(() => 0);
      if (status === 410 && target[kind] === device) {
        delete target[kind];
        save();
      }
      if (status !== 200) console.warn("Jarvis iPhone delivery", kind, status);
      return status === 200;
    },
  };
}
