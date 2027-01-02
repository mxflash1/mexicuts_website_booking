import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

export function airCommand(request) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "/usr/bin/ssh",
      [
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "IdentitiesOnly=yes",
        "-o",
        "ConnectTimeout=5",
        "-o",
        "StrictHostKeyChecking=yes",
        "-i",
        join(homedir(), ".ssh/id_ed25519_mexi_air"),
        process.env.MEXISUITE_AIR_HOST || "mexi-air",
        '/usr/bin/python3 "$HOME/Library/Application Support/JarvisAir/air.py"',
      ],
      { timeout: 23000, maxBuffer: 131072 },
      (err, out) => {
        if (err)
          return reject(
            Error("MacBook Air unavailable. Check Tailscale and wake the Mac."),
          );
        try {
          const result = JSON.parse(out);
          if (result.error) return reject(Error(result.error));
          if (!result.message) throw Error();
          resolve(result);
        } catch {
          reject(
            Error("Mac response unavailable. Check the Air before retrying."),
          );
        }
      },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(request));
  });
}
export async function airPlan(
  message,
  send = airCommand,
  { desktop = false } = {},
) {
  let q = message
    .trim()
    .replace(/^(?:hey )?jarvis[, ]+/i, "")
    .replace(/^please /i, "");
  const device = "(?:my |the )?(?:macbook air|macbook|mac|computer|laptop|air)";
  // Normalise polite launches only. Never alter text being typed or searched.
  if (/^(?:(?:can|could|would) you (?:please )?)?(?:open|launch)\b/i.test(q)) {
    q = q
      .replace(/^(?:can|could|would) you (?:please )?/i, "")
      .replace(/,? please[.!?]*$/i, "")
      .replace(/, on /i, " on ");
  }
  const local = q
    .replace(/^on my (?:computer|mac|laptop)[,: ]+/i, "")
    .replace(/ on my (?:computer|mac|laptop)[.!?]*$/i, "")
    .replace(/[.!?]+$/, "");
  if (
    desktop ||
    local !== q.replace(/[.!?]+$/, "") ||
    /\bmac shortcuts?\b/i.test(q)
  ) {
    const browse = local
      .replace(/^(?:can|could|would) you (?:please )?/i, "")
      .replace(/^(show|list|open|reveal|find|locate) me /i, "$1 ")
      .replace(/^(show|list|open|reveal|find|locate) (?:my|the) /i, "$1 ");
    const places = {
      desktop: "Desktop",
      documents: "Documents",
      downloads: "Downloads",
      pictures: "Pictures",
      movies: "Movies",
      music: "Music",
      applications: "Applications",
      apps: "Applications",
    };
    const item = (op, value, query = "") =>
      send({
        op,
        value,
        query: query.replace(
          / dot (pdf|docx|txt|md|png|jpe?g|xlsx|csv|mov|mp4|pptx)$/i,
          (_, ext) => "." + ext.toLowerCase(),
        ),
      });
    const path = browse.match(
      /^(open|show|reveal|locate) (?:file |folder |application )?(~?\/[^\n]+)$/i,
    );
    if (path)
      return item(
        /^open$/i.test(path[1]) ? "openItem" : "reveal",
        /^open application /i.test(browse) ? "Applications" : "Recent",
        path[2],
      );
    const latest = browse.match(
      /^(open|show|reveal) (?:last|latest|newest|most recent) (download|file)(?: in (?:my )?(downloads|desktop|documents|pictures|movies|music))?$/i,
    );
    if (latest)
      return item(
        /^open$/i.test(latest[1]) ? "openItem" : "reveal",
        places[latest[3]?.toLowerCase()] ||
          (/^download$/i.test(latest[2]) ? "Downloads" : "Recent"),
      );
    if (
      /^(?:show|list|find|open|browse) (?:all )?(?:my )?(?:recent )?files$/i.test(
        browse,
      )
    )
      return item("files", "Recent");
    if (
      /^(?:(?:show|list|browse) (?:all )?(?:my )?(?:installed )?(?:apps|applications)|what (?:apps|applications) (?:do i have|are installed))$/i.test(
        browse,
      )
    )
      return item("files", "Applications");
    const contents = browse.match(
      /^(?:show|list|browse) (?:all )?(?:the |my )?files (?:in|on|from) (?:my |the )?(desktop|documents|downloads|pictures|movies|music)(?: folder)?$/i,
    );
    if (contents) return item("files", places[contents[1].toLowerCase()]);
    const named = browse.match(
      /^(open|show|reveal|locate|find) (?:file |folder )?(.+?) (?:in|from|on) (?:my |the )?(desktop|documents|downloads|pictures|movies|music|applications|apps)(?: folder)?$/i,
    );
    if (named)
      return item(
        /^open$/i.test(named[1])
          ? "openItem"
          : /^(find|locate)$/i.test(named[1])
            ? "locate"
            : "reveal",
        places[named[3].toLowerCase()],
        named[2],
      );
    const standalone = browse.match(
      /^(open|show|reveal|find|locate) (?:file (?:called |named )?(.+)|(.+(?:\.| dot )(?:pdf|docx|txt|md|png|jpe?g|xlsx|csv|mov|mp4|pptx)))$/i,
    );
    if (standalone)
      return item(
        /^open$/i.test(standalone[1])
          ? "openItem"
          : /^(find|locate)$/i.test(standalone[1])
            ? "locate"
            : "reveal",
        "Recent",
        standalone[2] || standalone[3],
      );
    const appName = browse.match(
      /^(?:show|reveal) (.+?) (?:app|application)$/i,
    );
    if (appName) return item("reveal", "Applications", appName[1]);
    const app = browse.match(
      /^(show|reveal|open|launch) (?:app|application) (.+)$/i,
    );
    if (app)
      return item(
        /^(open|launch)$/i.test(app[1]) ? "openItem" : "reveal",
        "Applications",
        app[2],
      );
    const folder = browse.match(
      /^(open|show|list|what['’]s in|what is in|reveal (?:the )?(?:latest|newest) (?:download|file in)) (?:me )?(?:my |the )?(desktop|documents|downloads|pictures|movies|music|applications)(?: folder)?$/i,
    );
    if (folder) {
      const value = places[folder[2].toLowerCase()];
      const op = /^open$/i.test(folder[1])
        ? "folder"
        : /^reveal/i.test(folder[1])
          ? "reveal"
          : "files";
      if (!(op === "folder" && value === "Music" && !/folder/i.test(local)))
        return item(op, value);
    }
    if (
      /^(?:list|show|what are)(?: me)? (?:my )?(?:mac )?shortcuts$/i.test(local)
    ) {
      const { message } = await send({ op: "shortcuts" });
      return { message };
    }
    const shortcut = local.match(
      /^(?:run|start) (?:the |my )?(?:mac )?shortcut[ :]+(.+)$/i,
    );
    if (shortcut) {
      const { names } = await send({ op: "shortcuts" });
      const matches = names.filter(
        (n) => n.toLowerCase() === shortcut[1].toLowerCase(),
      );
      if (matches.length !== 1)
        return {
          message: "Name one exact shortcut. Ask me to list Mac shortcuts.",
        };
      if (
        /^(capture (folder )?to brain|sync (calendar|reminders) to brain)$/i.test(
          matches[0],
        )
      )
        return {
          message:
            "That shortcut targets the retired local vault. Use the server Second Brain commands instead.",
        };
      return {
        message: "Run Mac shortcut “" + matches[0] + "”?",
        confirmLabel: "Run shortcut",
        run: async () =>
          (await send({ op: "shortcut", value: matches[0] })).message,
      };
    }
    const web = local.match(
      /^(?:(?:can|could|would) you )?(?:please )?(?:open|visit|go to|show(?: me)?|pull up|bring up) ((?:https:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)(?: in (?:my |the )?browser)?$/i,
    );
    if (web && !/^[^/:]+\.(?:html?|png|jpe?g|webp|gif|pdf|docx?|mp4|mov|md|csv|txt|xls[x]?)$/i.test(web[1]))
      return send({
        op: "website",
        value: /^https:/i.test(web[1]) ? web[1] : "https://" + web[1],
      });
  }
  const download = q.match(
    /^(?:(?:can|could|would) you )?(?:please )?(download|install) (.+?)(?: (?:on|to|onto|for) (?:my |the )?(?:home )?(?:computer|mac|laptop|macbook air))?[.!?]*$/i,
  );
  if (
    download &&
    (desktop || /\b(?:mac|laptop|computer|macbook air)\b/i.test(q))
  ) {
    if (/^(it|that|this)$/i.test(download[2]))
      return { message: "Which app should I download?" };
    if (/^willow voice$/i.test(download[2])) return send({ op: "willow" });
    return airPlan("Run on my Mac: " + q, send);
  }
  const task = q.match(
    /^(?:run on my (?:mac|computer|laptop)|(?:start|run) (?:a )?mac task|(?:handle|do) this on my (?:computer|mac|laptop))[:, ]+([\s\S]+)$/i,
  );
  if (task)
    return {
      message:
        "Start a separate Codex session on your Mac for this task?\n" + task[1],
      confirmLabel: "Start Mac task",
      run: async () => (await send({ op: "task", value: task[1] })).message,
    };
  const spokenFile = local.match(
    /^(read|write|append to) (?:the )?(?:file )?([^/\n:]+?) in (?:my )?(downloads|desktop|documents)(?: folder)?(?:: (.+))?$/i,
  );
  if (spokenFile && (desktop || /^on my /i.test(q))) {
    const [, verb, raw, location, body] = spokenFile;
    const name = raw.replace(
      / dot (txt|md|csv|json|html|log|pdf|docx|rtf)$/i,
      (_, ext) => "." + ext.toLowerCase(),
    );
    if (!/^\w[^/]*\.[a-z0-9]+$/i.test(name))
      throw Error("Include the filename extension, like notes dot txt.");
    const path =
      "~/" +
      location[0].toUpperCase() +
      location.slice(1).toLowerCase() +
      "/" +
      name;
    return airPlan(verb + " " + path + (body ? ": " + body : ""), send, {
      desktop: true,
    });
  }
  const file = q.match(
    /^(on my (?:mac|computer|laptop)[, ]+)?(read|write|append)(?: to)?(?: file)? ((?:~?\/)[^\n]+?)(?:: ([\s\S]+))?$/i,
  );
  if (file && (desktop || file[1])) {
    const op = file[2].toLowerCase(),
      value = file[3],
      text = file[4];
    if (op === "read")
      return { ...(await send({ op, value })), privateFile: true };
    if (!text) throw Error("Use write ~/Documents/note.txt: your text");
    const { revision, message } = await send({ op: "inspect", value });
    const action =
      revision === "new" ? "Create" : op === "write" ? "Replace" : "Append to";
    return {
      message: action + " " + message + "?\n" + text,
      confirmLabel: action + " file",
      run: async () => (await send({ op, value, text, revision })).message,
    };
  }
  const status = new RegExp(
    "^(" +
      device +
      " status|check " +
      device +
      "|what(?:'s| is) open on " +
      device +
      ")[?.!]*$",
    "i",
  );
  if (status.test(q))
    return { message: (await send({ op: "status", value: "" })).message };
  const prefix = q.match(
    new RegExp(
      "^(?:on )?" +
        device +
        "[, :]+(open|launch|search(?: for)?|type|click|press) (.+)$",
      "i",
    ),
  );
  const m =
    prefix ||
    q.match(
      new RegExp(
        "^(open|launch|search(?: for)?|type|click|press) (.+?) on " +
          device +
          "[?.!]*$",
        "i",
      ),
    ) ||
    (desktop &&
      q.match(
        /^(open|launch) ((?!(?:my |the )?(?:dashboard|projects?|work|tasks?|bookings?)\b)(?!.*\bon (?:my |the )?phone\b).+)$/i,
      ));
  if (!m) {
    if (desktop && /^(?:type|click|press) .+/i.test(q))
      return airPlan("On my Mac, " + q, send);
    return null;
  }
  const op = {
    open: "open",
    launch: "open",
    search: "search",
    type: "type",
    click: "click",
    press: "click",
  }[m[1].toLowerCase().split(" ")[0]];
  const value = op === "type" ? m[2] : m[2].replace(/[.!?]+$/, "").trim();
  if (!value || value.length > 500 || /[\x00-\x1f]/.test(value))
    throw Error("Use a single command of up to 500 characters.");
  if (op === "open") {
    // The Air accepts only fixed bundle identifiers. Keep dictated text and searches literal.
    const app = value
      .replace(/^up\s+/i, "")
      .replace(/^the\s+/i, "")
      .replace(/\s+app$/i, "")
      .trim();
    if (!app) throw Error("Name an app to open on the Air.");
    const name =
      /^(obsidian|ob sidian|obsidian md|up city and|city and)$/i.test(app)
        ? "Obsidian"
        : app;
    const opened = await send({ op, value: name }).catch((error) => {
      if (!/Application unavailable on the Air/.test(error.message))
        throw error;
      return send({ op: "openItem", value: "Applications", query: name });
    });
    if (opened.items) return opened;
    const { message } = opened;
    return {
      message: message.replace(
        /^Opened (.+) on the Air\.$/,
        "$1 is open on your Mac, sir.",
      ),
    };
  }
  const request = { op, value };
  if (op === "type" || op === "click") {
    const status = await send({ op: "status", value: "" });
    if (status.access !== "yes")
      return {
        message:
          "Enable Jarvis Air in Privacy & Security → Accessibility on the Air first.",
      };
    request.app = status.app;
  }
  const label = {
    type: "Insert text",
    click: "Press control",
    search: "Search Google",
  }[op];
  return {
    message:
      label +
      " on MacBook Air" +
      (request.app ? " in " + request.app : "") +
      "?\n" +
      value,
    confirmLabel: label,
    run: async () => (await send(request)).message,
  };
}
