// The private gateway serves one pinned owner. Keep replies in memory only.
export function receipts(now = Date.now, limit = 48, ttl = 30 * 60_000) {
  const entries = new Map();
  function read(id) {
    for (const [key, item] of entries)
      if (item.state !== "working" && now() - item.updated >= ttl)
        entries.delete(key);
    return entries.get(id) || { state: "unknown" };
  }
  function begin(id) {
    if (
      typeof id !== "string" ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
    )
      return { status: 400, error: "Invalid request ID." };
    if (read(id).state !== "unknown") return { duplicate: true };
    if (entries.size >= limit) {
      const oldest = [...entries].find(([, item]) => item.state !== "working");
      if (!oldest)
        return {
          status: 503,
          error: "Jarvis is at capacity. Try again shortly.",
        };
      entries.delete(oldest[0]);
    }
    const item = { state: "working", started: now() };
    entries.set(id, item);
    return {
      finish(event) {
        if (item.state !== "working") return;
        if (event.type === "result" && event.plan)
          Object.assign(item, { state: "ready", plan: event.plan });
        else if (event.error)
          Object.assign(item, { state: "failed", error: event.error });
        else return;
        item.updated = now();
        // Discard private replies even when the owner never checks back.
        const expiry = item.updated;
        setTimeout(() => {
          if (entries.get(id)?.updated === expiry) entries.delete(id);
        }, ttl).unref();
      },
    };
  }
  return { begin, read };
}
