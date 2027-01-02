const { webkit } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const js = require("node:fs").readFileSync("mac/Social.js", "utf8");
(async () => {
  const browser = await webkit.launch();
  try {
    for (const ig of [true, false]) {
      const p = await browser.newPage();
      const origin = ig
        ? "https://www.instagram.com"
        : "https://www.tiktok.com";
      await p.route("**/*", (r) =>
        r.fulfill({
          contentType: "text/html",
          body: `<a href="/mexi_cuts/"></a><a href="/@mexi_cuts"></a><div role="tab" aria-selected="true">Primary</div><div aria-label="Thread list"><div role="button" data-e2e="dm-new-conversation-item" data-conv-id="12" aria-selected="true"><div>Fixture</div><div>Can I book in today?</div><div>12:00</div></div></div><a href="/fixture/">Fixture</a><div contenteditable="true" role="textbox"></div><button>Send</button>`,
        }),
      );
      await p.goto(origin + (ig ? "/direct/t/123/" : "/messages"));
      await p.evaluate(() => {
        window.sends = 0;
        const editor = document.querySelector("[role=textbox]");
        editor.onpaste = (e) => {
          e.preventDefault();
          editor.textContent = e.clipboardData.getData("text/plain");
        };
        document.querySelector("button").onclick = () => {
          window.sends++;
          document.querySelector("[role=button]").children[1].textContent =
            "You: " + editor.textContent;
          editor.textContent = "";
        };
      });
      const run = (op, req = {}) =>
        p.evaluate(
          ({ js, ig, origin, op, req }) =>
            new (Object.getPrototypeOf(async () => {}).constructor)(
              "origin",
              "ig",
              "op",
              "req",
              js,
            )(origin, ig, op, req),
          { js, ig, origin, op, req },
        );
      const list = JSON.parse(await run("scanSocial"));
      assert.equal(list.length, 1);
      if(ig) {
        await p.evaluate(()=>{const e=document.querySelector('[data-conv-id]');e.insertAdjacentHTML('afterbegin','<div>Active</div>');e.lastElementChild.insertAdjacentHTML('beforebegin','<div>·</div>')});
        assert.deepEqual(JSON.parse(await run("scanSocial")),list);
        await p.evaluate(()=>{const e=document.querySelector('[data-conv-id]');e.firstElementChild.remove();e.lastElementChild.previousElementSibling.remove();e.children[1].textContent="2 new messages";e.onclick=()=>{e.onclick=null;e.children[1].textContent="Can I book in today?"};});
        assert.equal(await run("inspectSocial",{...list[0],reveal:true,name:"Mismatch"}),"changed");
        assert.equal(await run("inspectSocial",{...list[0],reveal:true}),"updated");
        assert.equal(await p.evaluate(()=>window.sends),0);
      }
      const req = {
        ...list[0],
        body: "Fixture reply",
        expires: Date.now() / 1000 + 60,
      };
      assert.match(
        await run("sendSocial", { ...req, name: "Someone else" }),
        /Nothing sent/,
      );
      assert.match(
        await run("sendSocial", { ...req, text: "Other" }),
        /Nothing sent/,
      );
      assert.match(
        await run("sendSocial", { ...req, expires: 0 }),
        /Nothing sent/,
      );
      assert.equal(await p.evaluate(() => window.sends), 0);
      assert.match(await run("sendSocial", req), /appeared/);
      await run("sendSocial", req);
      assert.equal(await p.evaluate(() => window.sends), 1);
      await p.evaluate((ig)=>{
        history.replaceState(null,"",ig?"/direct/requests/":"/messages");
        const row=document.querySelector("[role=button]");
        row.children[1].textContent="Are you free?";
        document.querySelector('a[href="/fixture/"]').href=ig?"/fixture/":"/@Fixture";
        const button=document.createElement("button");
        button.textContent="Accept";window.accepts=0;
        button.onclick=()=>{window.accepts++;button.remove();if(ig)history.replaceState(null,"","/direct/t/456/");else row.remove()};
        document.body.append(button);
        const original=document.createElement('p');original.textContent='Are you free?';document.body.append(original);
      },ig);
      const request={...req,section:"Requests",text:"Are you free?"};
      assert.match(await run("sendSocial",request),/Nothing sent/);
      assert.equal(await p.evaluate(()=>window.accepts),0);
      if(!ig){
        await p.evaluate(()=>{
          const box=document.createElement('div');
          box.dataset.e2e='dm-new-chatbox';
          box.innerHTML='<p data-e2e="dm-new-chat-nickname">Fixture</p><p data-e2e="chat-uniqueid">@fixture.test</p><div data-e2e="dm-new-chat-item"><a href="/@wrong"></a><p data-e2e="dm-new-message-text">Are you free?</p></div>';
          box.append([...document.querySelectorAll("button")].find(x=>x.innerText==="Accept"));
          document.body.append(box);
        });
        assert.match(await run("sendSocial",{...request,acceptRequest:true,body:undefined}),/Nothing sent/);
        assert.equal(await p.evaluate(()=>window.accepts),0);
        await p.evaluate(()=>document.querySelector('[data-e2e=dm-new-chat-item] a').href='/@fixture.test');
      }
      const result=await run("sendSocial",{...request,acceptRequest:true,body:ig?req.body:undefined});
      if(!ig){
        assert.equal(result,"tiktok:accepted");
        assert.equal(await p.evaluate(()=>window.sends),1);
        await p.evaluate(()=>{
          document.querySelector('[data-e2e=dm-new-chatbox]').remove();
          document.querySelector('[aria-label="Thread list"]').innerHTML =
            '<div role="button" data-e2e="dm-new-conversation-item" data-conv-id="12" aria-selected="true"><div>Fixture</div><div>Message request accepted. You can start chatting.</div><div>12:00</div></div>';
          const box=document.createElement('div');
          box.dataset.e2e='dm-new-chatbox';
          box.innerHTML='<p data-e2e="dm-new-chat-nickname">Fixture</p><p data-e2e="chat-uniqueid">@fixture.test</p><div data-e2e="dm-new-chat-item"><a href="/@fixture.test"></a><p data-e2e="dm-new-message-text">Are you free?</p></div>';
          box.append(document.querySelector('[role=textbox]'),document.querySelector('button'));
          document.body.append(box);
        });
        const primary={...request,section:"Primary",afterAcceptance:true};
        assert.equal(await run("inspectSocial",primary),"ready");
        assert.match(await run("sendSocial",{...primary,text:"stale"}),/Nothing sent/);
        assert.equal(await p.evaluate(()=>window.sends),1);
        await p.evaluate((body)=>{
          const button=document.querySelector('button');
          const wrapper=document.createElement('div');
          wrapper.innerHTML='<svg data-e2e="dm-new-send-btn" aria-label="Send" width="24" height="24"></svg>';
          wrapper.onclick=button.onclick;
          button.replaceWith(wrapper);
          document.querySelector('[role=textbox]').textContent=body;
        },req.body);
        assert.equal(await run("inspectSocial",{...primary,expected:req.body}),"ready:matching-draft");
        assert.match(await run("sendSocial",{...primary,body:"Different reply"}),/already a draft/);
        assert.equal(await p.evaluate(()=>window.sends),1);
        assert.match(await run("sendSocial",primary),/appeared/);
        assert.equal(await p.evaluate(()=>window.sends),2);
        await p.evaluate(()=>{
          document.querySelector('[data-conv-id]').children[1].textContent='Message request accepted. You can start chatting.';
        });
        assert.match(await run("sendSocial",primary),/appeared/);
      }
      assert.deepEqual(await p.evaluate(()=>[window.accepts,window.sends]),[1,ig?2:3]);
      await p.close();
    }
    console.log("Social routing fixtures passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
