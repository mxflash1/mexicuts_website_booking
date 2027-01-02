// Exercise the compact desktop bridge without connecting to any live services.
const { webkit } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
(async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage({userAgent:"MexiSuiteDesktop/1", viewport:{width:426,height:586},serviceWorkers:"block"});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>{
      window.webkit={messageHandlers:{jarvisDesktop:{postMessage:async cmd=>cmd==="agenda"?{eventList:[],reminderList:[]}:true}}};
    });
    await page.route("**/*",r=>{
      const url=new URL(r.request().url());
      if(url.pathname.startsWith("/jarvis/")){
        const file=path.basename(url.pathname.slice(8))||"index.html";
        return r.fulfill({path:path.join(__dirname,"personal",file)});
      }
      if(url.pathname==="/api/chat"){
        assert.equal(r.request().postDataJSON().suite,true);
        return r.fulfill({json:{type:"result",plan:{message:"There are three appointments."}}});
      }
      const fixture={day:"2027-01-01",tasks:[],messages:[],requests:[],portfolio:[],bookings:[],inboxOnline:true,brief:"All clear",compiledAt:new Date().toISOString(),studio:[]};
      return r.fulfill({json:url.pathname.endsWith("/session")?{csrf:"fixture"}:url.pathname.endsWith("/transcribe")?{text:"How full is today?"}:fixture});
    });
    await page.goto("https://fixture.invalid/jarvis/");
    await page.waitForSelector(".core:enabled");
    const suite=process.env.MEXISUITE_IOS || path.resolve(__dirname,"../../../mexi-cuts-editor/apps/ios/MexicutsCompanion");
    await page.evaluate(fs.readFileSync(path.join(suite,"AssistantOrb.js"),"utf8"));
    await page.evaluate(()=>window.jarvisOpened());
    assert.equal(await page.locator("#hud,.sky").count(),0);
    await page.waitForSelector(".core canvas");
    await page.click("#messageJarvis");
    await page.waitForSelector("#compose input");
    assert.equal(await page.locator("#openQueue").isVisible(),false);
    assert.equal(await page.locator("#openReelCalendar").count(),0);
    const response=await page.evaluate(()=>{window.jarvisClosed();window.jarvisPrepare();return window.jarvisCapture("AAAA")});
    assert.match(response.message,/three appointments/);
    assert.deepEqual(errors,[]);
    console.log("WebKit compact orb, composer, and native business request passed");
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
