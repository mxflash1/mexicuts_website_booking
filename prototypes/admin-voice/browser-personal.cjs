// Exercise the installed shell with a fixture identity and intercepted private API.
const { chromium, webkit } = require(
  process.env.PLAYWRIGHT_MODULE || "playwright",
);
const assert = require("node:assert/strict");
(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const p = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        serviceWorkers: "block",
      });
      p.setDefaultTimeout(12000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("console", (m) => {
        if (m.type() === "error") console.log(m.text().slice(0, 150));
      });
      const url =
        process.env.JARVIS_TEST_URL || "http://localhost:8796/jarvis/";
      await p.goto(url);
      await p.locator("#signin button:enabled").waitFor();
      await p.screenshot({
        path: "/tmp/jarvis-login-" + engine.name() + ".png",
      });
      let sent = 0;
      await p.route("**/firebase-auth.js", (r) =>
        r.fulfill({
          contentType: "text/javascript",
          headers: { "access-control-allow-origin": "*" },
          body: 'export const initializeAuth=()=>({}),browserLocalPersistence={},onIdTokenChanged=(a,f)=>f({getIdToken:async()=>"fixture"}),signInWithEmailAndPassword=()=>{},signOut=()=>{};',
        }),
      );
      await p.route("**/api/personal/**", (r) => {
        const op = r.request().url().split("/").at(-1);
        const data = r.request().postDataJSON();
        if (op === "reply") {
          assert.deepEqual(data, {
            id: "fixture",
            text: "See you at 4.",
            confirmed: true,
          });
          sent++;
        }
        return r.fulfill({
          json:
            op === "today"
              ? {
                  brief: "You have four confirmed cuts today.",
                  gap: "The first gap starts at 2 pm.",
                  opportunity: "Review one client message.",
                  messages: sent
                    ? []
                    : [
                        {
                          id: "fixture",
                          from: "+61411111111",
                          body: "Can I come in later?",
                          date: new Date().toISOString(),
                        },
                      ],
                  projects: [
                    {
                      title: "Studio",
                      date: "2026-12-26",
                      summary: "New editing workflow.",
                    },
                  ],
                  alerts: true,
                  inboxOnline: true,
                }
              : { text: "See you at 4.", status: "queued" },
        });
      });
      await p.reload();
      await p.locator("textarea").waitFor();
      await p.screenshot({
        path: "/tmp/jarvis-desk-" + engine.name() + ".png",
      });
      assert.equal(
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await p.locator("textarea").fill("Say 4 works");
      await p.getByText("Draft reply").click();
      await p.waitForFunction(
        () => document.querySelector("textarea").value === "See you at 4.",
      );
      assert.equal(sent, 0);
      p.once("dialog", (d) => d.accept());
      await p.getByText("Send SMS").click();
      await p.getByText("No open texts in recent shop messages.").waitFor();
      assert.equal(sent, 1);
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        "login, mobile layout, draft and approved send passed",
      );
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
