import { layout } from "./layouts.js";

// The original desk and its voice frame share one Atlas document view.
export function openProjects(items, { select, ask, talk, stop }) {
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Project dashboard");
  const host = document.createElement("div");
  dialog.append(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML =
    '<link rel="stylesheet" href="/jarvis/layouts.css"><main><div id="launcher">' +
    layout() +
    '</div><div id="reply"><div id="answer"></div></div></main>';
  const $ = (id) => root.getElementById(id);
  const orb = root.querySelector(".core");
  orb.setAttribute("aria-label", "Talk to Jarvis");
  const element = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  const button = (title, handler) => {
    const b = element("button", title);
    b.onclick = handler;
    return b;
  };
  const hide = () => {
    dialog.close();
    dialog.remove();
  };
  function dismiss() {
    select(undefined);
    stop();
    hide();
  }
  function all() {
    select(undefined);
    hide();
    ask("Show my projects");
  }
  orb.onclick = () => {
    hide();
    talk();
  };
  dialog.oncancel = dismiss;
  document.body.append(dialog);
  function projectWindow(items) {
    const panel = $("answer");
    $("reply").classList.add("projects");
    const date = (value) =>
      value
        ? new Date(value + "T12:00:00Z").toLocaleDateString("en-AU", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          })
        : "Undated";
    function show(project) {
      select(project?.id);
      const bar = element("div", "");
      bar.className = "projectBar";
      const close = button("×", () => {
        dismiss();
      });
      close.setAttribute("aria-label", "Close projects");
      bar.append(
        project
          ? button("‹ Projects", () => (items.length === 1 ? all() : show()))
          : element("strong", "Projects · " + items.length),
        close,
      );
      panel.replaceChildren(bar);
      if (!project) {
        for (const p of items) {
          const row = button("", () => show(p));
          row.className = "projectRow";
          row.append(
            element("strong", p.title),
            element("small", date(p.updates[0]?.date)),
            element(
              "span",
              p.updates[0]?.summary || p.status || "No update recorded",
            ),
          );
          panel.append(row);
        }
      } else {
        const paper = element("div", "");
        paper.className = "projectPaper";
        paper.append(element("h2", project.title));
        if (project.status) paper.append(element("p", project.status));
        for (const [label, body] of [
          ["Latest update", project.updates[0]?.summary],
          ["Next step", project.next],
          ["Blockers", project.blockers],
        ]) {
          paper.append(
            element(
              "h3",
              label +
                (label === "Latest update"
                  ? " · " + date(project.updates[0]?.date)
                  : ""),
            ),
            element("p", body || "Not recorded"),
          );
        }
        if (project.updates.length > 1) {
          const more = element("details", "");
          more.append(element("summary", "Earlier updates"));
          for (const u of project.updates.slice(1))
            more.append(element("h3", date(u.date)), element("p", u.summary));
          paper.append(more);
        }
        paper.append(
          element("small", "Second Brain / Projects / " + project.id),
        );
        panel.append(paper);
      }
      $("reply").scrollTop = 0;
    }
    show(items.length === 1 ? items[0] : undefined);
  }

  projectWindow(items);
  dialog.showModal();
  return hide;
}
