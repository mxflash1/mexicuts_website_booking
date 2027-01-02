import http from "node:http";
import { join } from "node:path";
import { homedir } from "node:os";
export const socketPath = join(homedir(), ".local/share/jarvis/agent.sock");
export function runAgent(turn, force = false) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath, path: "/turn", method: "POST", timeout: 210000 },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (s) => (data += s));
        res.on("end", () => {
          try {
            const result = JSON.parse(data);
            if (result.error) reject(Error(result.error));
            else resolve(result.plan);
          } catch {
            reject(
              Error(
                "Jarvis returned an incomplete result. Check your saved work.",
              ),
            );
          }
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () =>
      reject(
        Error(
          "The private Jarvis worker is unavailable. Check its service on the home server.",
        ),
      ),
    );
    req.end(JSON.stringify({ turn, force }));
  });
}
