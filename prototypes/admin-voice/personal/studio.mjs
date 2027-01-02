export async function studio(path, body) {
  const origin = "http://127.0.0.1:8787";
  try {
    const response = await fetch(origin + "/api/studio/" + path, {
      method: body ? "POST" : "GET",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    const data = await response.json();
    if (!response.ok || (body && !(await studioReadback(path, body, data))))
      throw Error();
    return data;
  } catch {
    throw Error(
      body
        ? "I couldn’t verify that change. Check Studio before retrying."
        : "I couldn’t read Studio. Try again shortly.",
    );
  }
}

// Check the Studio record, never treat queued work as provider delivery.
export async function studioReadback(path, body, result, get = studio) {
  const [group, id, action] = path.split("/");
  if (group === "ideas") {
    const item = (await get("ideas")).find(
      (x) => x.id === (body.id || result.id),
    );
    return (
      !!item &&
      ["title", "context", "archived", "dailyEligible"].every(
        (k) => body[k] === undefined || item[k] === body[k],
      )
    );
  }
  if (group === "schedule" && id === "haircuts") {
    const rows = (await get("schedule")).haircuts;
    return action === "remove"
      ? !rows.some((x) => x.id === body.id)
      : rows.some(
          (x) => x.id === result.id && x.completedOn === body.completedOn,
        );
  }
  if (group === "stories" && action) {
    const row = await get("stories/" + id);
    return (
      row.id === id &&
      row.revision > body.revision &&
      row.status === result.status &&
      (!body.category || row.category === body.category) &&
      (!body.audio || row.audio === body.audio)
    );
  }
  if (group === "jobs" || path === "daily/create") {
    if (["details", "labels"].includes(action)) return true; // Per-field comparison in studio-actions.
    const key = group === "jobs" && id ? id : result.id;
    if (!/^phone-[a-f0-9]{16}$/.test(key)) return false;
    if (action === "delete")
      return (await get("jobs?trash=1")).some((x) => x.id === key);
    const row = await get("jobs/" + key);
    if (row.id !== key) return false;
    if (action === "approve")
      return (
        row.approval?.sha256 === body.sha256 &&
        row.approval.version === body.version
      );
    if (action === "reschedule")
      return (
        !!row.reschedule?.requestedAt &&
        row.reschedule.requestedAt === result.reschedule?.requestedAt
      );
    if (action === "publish")
      return ["publish_requested", "published"].includes(row.status);
    if (action === "soundtrack")
      return row.soundtrack?.id === body.soundtrackId;
    if (result.editRequestId) return row.editRequestId === result.editRequestId;
    return row.title === result.title;
  }
  return true;
}
