// Persist only an opaque lookup key. Reconnecting never sends the prompt again.
export function trackRequests(api, bridge, restore) {
  const key = "jarvis.pending.v1";
  const pill = document.createElement("button");
  pill.id = "requestStatus";
  pill.hidden = true;
  pill.setAttribute("aria-live", "polite");
  document.body.append(pill);
  const title = document.title;
  let current,
    timer,
    last,
    checking = false;
  function show(state, label) {
    pill.hidden = !label;
    pill.textContent = label || "";
    pill.dataset.state = state;
    document.title = label ? label + " · Jarvis" : title;
    if (last !== state && bridge)
      void bridge.postMessage("request:" + state).catch(() => {});
    last = state;
  }
  function release(task, result) {
    task.resolve?.(result);
    delete task.resolve;
  }
  function clear() {
    clearTimeout(timer);
    if (localStorage.getItem(key) === current?.id) localStorage.removeItem(key);
    current = null;
    show("idle");
  }
  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(check, delay);
  }
  function deliver() {
    if (!current?.plan || current.resolve || !restore(current)) return;
    current.shown = true;
    if (
      !current.plan.job ||
      !["queued", "running"].includes(current.plan.job.state)
    )
      clear();
  }
  async function check() {
    if (checking || !current) return;
    const task = current;
    checking = true;
    try {
      const result = task.plan
        ? { plan: task.plan }
        : await api("request-status", { requestId: task.id });
      if (current !== task) return;
      if (result.state === "working") {
        const age = Math.max(
          0,
          Math.floor((Date.now() - result.started) / 1000),
        );
        show("working", "Received · Working · " + age + "s");
        schedule(age < 2 ? 350 : age < 10 ? 900 : 3000);
        return;
      }
      if (result.state === "unknown") {
        release(task);
        show("unknown", "Receipt unavailable · Check again");
        return;
      }
      if (result.state === "failed") {
        task.plan = { message: result.error };
        show("failed", "Request failed · View");
      } else {
        if (!result.plan) throw Error();
        const plan = (task.plan = result.plan);
        if (plan.job) {
          if (task.following) {
            const { job } = await api("job", { jobId: plan.job.id });
            if (current !== task) return;
            if (!job) throw Error();
            plan.job = job;
          }
          task.following = true;
          if (["queued", "running"].includes(plan.job.state)) {
            show(
              "working",
              plan.job.state === "queued" ? "Received · Queued" : "Job running",
            );
            schedule(3000);
            if (task.resolve) release(task, task.plan);
            else if (!task.shown) deliver();
            return;
          }
        }
        if (["blocked", "cancelled", "failed"].includes(plan.job?.state))
          show("failed", "Job " + plan.job.state + " · View");
        else if (plan.actionId || plan.reviewUpdate)
          show("review", "Needs approval · View");
        else show("ready", "Reply ready · View");
      }
      if (task.resolve) release(task, task.plan);
      else if (!task.shown) deliver();
    } catch {
      if (current === task) {
        release(task);
        show("offline", "Connection lost · Checking again");
        schedule(5000);
      }
    } finally {
      checking = false;
      if (current && current !== task && !current.sending) schedule(0);
    }
  }
  pill.onclick = () => {
    if (current?.sending || current?.resolve) return;
    if (current?.plan) deliver();
    else void check();
  };
  function resume() {
    if (!current) {
      const id = localStorage.getItem(key);
      if (!id) return;
      current = { id };
    }
    if (current.sending || current.resolve) return;
    if (current.plan && !current.shown) deliver();
    else if (!current.plan || current.following) void check();
  }
  async function send(body, action = "chat") {
    clearTimeout(timer);
    const id = crypto.randomUUID();
    current = { id, text: body.message, sending: true };
    localStorage.setItem(key, id);
    show("sending", "Sending…");
    let response;
    try {
      response = await api(action, { ...body, requestId: id });
    } catch (error) {
      current.sending = false;
      if (error.rejected) {
        clear();
        throw error;
      }
      show("offline", "Delivery uncertain · Checking");
      schedule(250);
      return;
    }
    current.sending = false;
    if (response?.type !== "accepted" || response.requestId !== id) {
      clear();
      return response;
    }
    show("working", "Received · Working");
    // Keep the original turn for speech while it is still in the foreground.
    return new Promise((resolve) => {
      current.resolve = resolve;
      void check();
    });
  }
  function finish(visible) {
    if (!current?.plan) return;
    current.shown = visible;
    if (visible && !["queued", "running"].includes(current.plan.job?.state))
      clear();
    else if (!visible) deliver();
  }
  return {
    send,
    finish,
    resume,
    get active() {
      return !!current;
    },
  };
}
