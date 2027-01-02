// Tailscale Serve strips incoming identity headers before inserting its own.
// Only trust the installed loopback proxy, the pinned owner and same-origin UI.
export function privateRequest(req, origin, login) {
  const h = req.headers;
  return Boolean(
    login &&
    req.socket.remoteAddress === "127.0.0.1" &&
    h.host === new URL(origin).host &&
    h["tailscale-user-login"] === login &&
    h["x-jarvis-client"] === "personal" &&
    !h.authorization &&
    (!h.origin || h.origin === origin) &&
    (!h["sec-fetch-site"] || h["sec-fetch-site"] === "same-origin") &&
    (req.method === "GET" || (req.method === "POST" && h.origin === origin)),
  );
}
