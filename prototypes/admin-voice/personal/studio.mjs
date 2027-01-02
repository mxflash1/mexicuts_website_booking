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
    if (!response.ok) throw Error();
    return data;
  } catch {
    throw Error(
      body
        ? "I couldn’t verify that change. Check Studio before retrying."
        : "I couldn’t read Studio. Try again shortly.",
    );
  }
}
