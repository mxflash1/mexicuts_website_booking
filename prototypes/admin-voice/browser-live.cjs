// Isolated browser test: all authenticated API responses/writes are fixtures.
// Actual endpoint authorization is tested separately; no customer data is changed.
const { chromium, webkit } = require(
  process.env.PLAYWRIGHT_MODULE || "playwright",
);
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const endpoint = "https://moliveracervantes-k6xvkl2.tail4df70c.ts.net:8443";
(async () => {
  for (const [name, type] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ]) {
    const browser = await type.launch();
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    const errors = [];
    let applies = 0,
      headerChecked = false;
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("https://mexicuts.au/js/admin-voice*", (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: fs.readFileSync(
          root + "/public" + new URL(r.request().url()).pathname,
        ),
      }),
    );
    await page.route("https://mexicuts.au/css/admin-voice*", (r) =>
      r.fulfill({
        contentType: "text/css",
        body: fs.readFileSync(root + "/public/css/admin-voice.css"),
      }),
    );
    await page.route("https://mexicuts.au/voice/**", (r) => {
      const file =
        new URL(r.request().url()).pathname.split("/").pop() || "index.html";
      const type = file.endsWith(".js")
        ? "text/javascript"
        : file.endsWith(".css")
          ? "text/css"
          : "text/html";
      return r.fulfill({
        contentType: type,
        body: fs.readFileSync(root + "/prototypes/admin-voice/" + file),
      });
    });
    await page.route(endpoint + "/**", async (r) => {
      const req = r.request(),
        url = new URL(req.url()).pathname;
      const headers = {
        "access-control-allow-origin": "https://mexicuts.au",
        "access-control-allow-headers":
          "authorization,content-type,x-voice-token",
        "access-control-allow-methods": "GET,POST,OPTIONS",
      };
      if (req.method() === "OPTIONS")
        return r.fulfill({ status: 204, headers });
      assert.equal(req.headers().authorization, "Bearer fixture-admin-token");
      headerChecked = true;
      let value;
      if (url === "/api/session") value = { csrf: "fixture", mode: "live" };
      if (url === "/api/bookings")
        value = {
          bookings: [],
          today: "2030-12-03",
          loadedAt: new Date().toISOString(),
        };
      if (url === "/api/chat" && req.postDataJSON().message.includes("behind")) {
        const { jarvis } = await import("./jarvis.mjs");
        const { validatePlan } = await import("./model.mjs");
        const data = {
          today: "2030-12-03", loadedAt: "2030-12-02T22:00:00Z",
          availability: { businessHours: { Tuesday: { enabled: true, startTime: "09:00", endTime: "17:00" } } },
          bookings: [{id:"b",name:"Test Client",status:"approved",timeSlot:"2030-12-03 09:00 AM",price:30}],
        };
        return r.fulfill({ headers, contentType: "application/x-ndjson",
          body: JSON.stringify({ type: "result", plan: validatePlan(jarvis(req.postDataJSON().message,data),data) }) + "\n" });
      }
      if (url === "/api/chat")
        return r.fulfill({
          headers,
          contentType: "application/x-ndjson",
          body:
            JSON.stringify({
              type: "result",
              plan: {
                kind: "cash",
                actionId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
                message: "Ready to mark Test Client paid in cash.",
                bookings: [
                  {
                    id: "test",
                    name: "Test Client",
                    timeSlot: "2030-12-03 09:15 AM",
                    service: "Fade",
                    price: 20,
                    status: "approved",
                    paymentStatus: "unpaid",
                  },
                ],
              },
            }) + "\n",
        });
      if (url === "/api/speech")
        return r.fulfill({
          headers,
          contentType: "audio/wav",
          body: fs.readFileSync("/tmp/mexicuts-kokoro-http.wav"),
        });
      if (url === "/api/apply") {
        assert.equal(JSON.parse(req.postData()).confirmed, true);
        applies++;
        value = {
          kind: "cash",
          message: "Test Client marked paid in cash.",
          bookings: [
            {
              id: "test",
              name: "Test Client",
              timeSlot: "2030-12-03 09:15 AM",
              service: "Fade",
              price: 20,
              status: "approved",
              paymentStatus: "paid",
              paymentMethod: "cash",
            },
          ],
        };
      }
      return r.fulfill({
        headers,
        contentType: "application/json",
        body: JSON.stringify(value),
      });
    });
    await page.route("https://mexicuts.au/admin_mxcts2010.html", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: `<html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/css/admin-voice.css"></head><body><main><h1>Admin test fixture</h1></main><script>const user={getIdTokenResult:async()=>({claims:{admin:true}}),getIdToken:async()=>'fixture-admin-token'};const auth={currentUser:user,onIdTokenChanged(cb){window.authChange=cb;cb(user)}};window.firebase={apps:[{}],auth:()=>auth};</script><script type="module" src="/js/admin-voice-launcher.js"></script></body></html>`,
      }),
    );
    await page.goto("https://mexicuts.au/admin_mxcts2010.html");
    await page.locator(".admin-voice-launcher").click();
    await page.waitForFunction(
      () => document.querySelector(".admin-voice-connection").hidden,
    );
    const frame = page.frames().find((f) => f.url().includes("/voice/"));
    await frame.locator("#sound").click();
    await frame.getByText("15 min behind").click();
    await frame.locator(".draft").waitFor();
    assert.match(await frame.locator(".draft").textContent(), /9:15 am/);
    assert.equal(await frame.locator("#proposal").isVisible(), false);
    assert.equal(applies, 0);
    await frame.locator("#sound").click();
    if (!(await frame.locator("#message").isVisible()))
      await frame.locator("#keyboard").click();
    await frame.locator("#message").fill("Test Client paid cash");
    await frame.locator("#text-form button").click();
    await frame.locator("#proposal button").first().waitFor();
    assert.equal(applies, 0);
    if(name==='webkit'){
      await frame.waitForFunction(()=>['Speaking','Reply ready'].includes(document.getElementById('status').textContent));
      if(await frame.locator('#status').textContent()==='Reply ready')await frame.locator('#sound').click();
    }
    try { await frame.waitForFunction(
      () => document.getElementById("status").textContent === "Speaking",null,{timeout:12000}
    ); } catch(e) { console.log(name,await frame.locator('#status').textContent(),await frame.locator('#voice-help').textContent());await page.screenshot({path:'/tmp/mexicuts-voice-audio-failure.png'});throw e; }
    await frame.locator("#proposal button").first().click();
    await frame.waitForFunction(() =>
      document.getElementById("proposal").textContent.includes("SAVED"),
    );
    assert.equal(applies, 1);
    assert.ok(headerChecked);
    assert.match(await frame.locator("#choices .badge").textContent(), /PAID/);
    assert.equal(
      await frame.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page.screenshot({ path: "/tmp/mexicuts-live-" + name + ".png" });
    await frame.locator("#end").click();
    await page.waitForFunction(()=>!document.querySelector(".admin-voice-dialog").open);
    await page.evaluate(() => authChange(null));
    assert.equal(
      await page.locator(".admin-voice-launcher").isVisible(),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      name +
        ": mobile layout, authenticated relay, explicit save, real WAV playback, close/logout passed",
    );
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
