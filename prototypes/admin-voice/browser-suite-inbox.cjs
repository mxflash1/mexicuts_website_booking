const { webkit } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await webkit.launch();
  try {
    const p = await browser.newPage({
      userAgent: "MexiSuiteIOS/6",
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
    });
    p.setDefaultTimeout(7000);
    let sent = 0,
      n = 0;
    const chats = [];
    await p.route("**/api/**", (r) => {
      const path = new URL(r.request().url()).pathname;
      const data = r.request().postDataJSON() || {};
      if (path === "/api/session")
        return r.fulfill({ json: { csrf: "fixture" } });
      if (path === "/api/chat") {
        chats.push(data);
        const body = n++ ? "Edited" : "Hello https://example.org";
        return r.fulfill({
          json: {
            type: "result",
            plan: {
              message: "Send via Instagram to Fixture?\n" + body,
              privateMessage: true,
              actionId: "control:" + n,
              confirmLabel: "Send via Instagram",
              selection: "fixture",
              draftBody: body,
              draftPrefix: "Edit draft: ",
            },
          },
        });
      }
      if (path === "/api/apply") {
        assert.deepEqual(data, { actionId: "control:2", confirmed: true });
        sent++;
      }
      return r.fulfill({ json: { message: "Fixture complete" } });
    });
    await p.goto("http://localhost:8796/jarvis/");
    await p.locator("#messageJarvis").click();
    const input = p.locator("#message");
    await input.fill(
      "Reply to Fixture on Instagram: Hello https://example.org",
    );
    await input.press("Enter");
    const editor = p.locator("#review textarea"),
      send = p.getByText("Send via Instagram", { exact: true });
    await editor.fill("Edited");
    assert.ok(await send.isDisabled());
    assert.equal(sent, 0);
    assert.equal(await p.locator("#answer a").count(), 0);
    await p.getByText("Review edits", { exact: true }).click();
    await p.waitForFunction(() =>
      document.querySelector("#answer").textContent.includes("Edited"),
    );
    assert.equal(chats[1].selection, "fixture");
    assert.equal(chats[1].message, "Edit draft: Edited");
    assert.deepEqual(chats[1].history, []);
    await send.click();
    await p.getByText("Fixture complete", { exact: true }).waitFor();
    assert.equal(sent, 1);
    console.log("Assistant WebKit manual draft fixture passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
