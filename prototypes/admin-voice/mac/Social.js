// Executed in an isolated WebKit world on the provider's own inbox.
if (location.origin !== origin || !(ig ? /^\/direct\//.test(location.pathname) : /^\/messages(?:\/|$)/.test(location.pathname))) return '';
const all=(sel,root=document)=>[...root.querySelectorAll(sel)];
const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const section=req.section||"Primary";
if(section!=="Primary"){
 const tab=ig?all('[role=tab]').find(el=>clean(el.textContent)===section):
 all('[role=button]').find(el=>/^Message requests/i.test(clean(el.innerText)));
 if(tab&&tab.getAttribute("aria-selected")!=="true"&&op!=="sendSocial"){
  tab.click();await wait(1100);
 }
}
const account=()=>!!document.querySelector(ig?'a[href="/mexi_cuts/"]':'a[href="/@mexi_cuts"]');
if(!account())return '';
if(ig && section!=="Requests" && op!=="sendSocial" && !all('[role=tab][aria-selected=true]').some(t=>clean(t.textContent)===section))return '';
if(ig && section==="Requests" && !location.pathname.startsWith("/direct/requests/"))return '';
const entries=()=>all(ig&&section==="Requests"?'[role="button"]':ig?'[aria-label="Thread list"] [role="button"]':'[data-e2e="dm-new-conversation-item"]').flatMap(el=>{
 const lines=el.innerText.split('\n').map(clean).filter(Boolean);
 if (lines.length<3 || el.closest('[role=list]'))return [];
 const unread=!!el.querySelector('[data-e2e=dm-new-conversation-unread], [aria-label="Unread"]');
 // An online contact gets an extra presence line before the display name.
 const presence=ig && lines.length>=5 && /^Active(?: now)?$/i.test(lines[0]);
 const offset=presence || (!ig && unread && /^\d+$/.test(lines[0])) ? 1:0;
 const name=lines[offset],text=lines[offset+1];
 const key=ig?name+"|"+(el.querySelector("img")?.src.split("?")[0].split("/").pop()||""):el.getAttribute('data-conv-id');
 if(!key||!name||!text||name.length>120||text.length>800)return [];
 const time=lines.slice(offset+2).find(x=>/^\d{1,2}:\d\d$|^\d+\s*[smh]$|^now$|^just now$/i.test(x))||'';
 return [{name,text,key,unread,time,el}];
});
// An explicit chat open can mark a verified Instagram DM as read. Never
// accept a request, focus an editor or type during this operation.
if (op==="inspectSocial" && ig && req.reveal===true && section!=="Requests") {
 const matches=entries().filter(r=>r.key===req.key);
 if(matches.length!==1 || matches[0].name!==req.name || !/^(?:[1-9]\d*\+? new messages?|new message)$/i.test(matches[0].text))return "changed";
 matches[0].el.click();
 for(let n=0;n<12;n++){
   await wait(250);
   const row=entries().find(r=>r.key===req.key && r.name===req.name);
   if(row && row.text!==matches[0].text) return "updated";
 }
 return "pending";
}
const inspectHandoff=!ig && section==='Primary' && req.afterAcceptance===true && op==='inspectSocial';
if(op==='inspectSocial'&&!inspectHandoff)return JSON.stringify({path:location.pathname.replace(/\d+/g,"#"),tabs:all('[role=tab][aria-selected=true]').map(el=>clean(el.textContent).slice(0,8)),types:[...new Set(all('[data-e2e]').map(el=>el.dataset.e2e).filter(x=>/dm-new|request/.test(x)))],count:entries().length,unread:entries().filter(x=>x.unread).length,timed:entries().filter(x=>x.time).length});
if(op==='scanSocial')return JSON.stringify(entries().map(({el,...item})=>item));
if(op!=='sendSocial'&&!inspectHandoff)return '';
const match=()=>entries().filter(x=>x.key===req.key);
const handoff=!ig && section==='Primary' && req.afterAcceptance===true;
const acceptOnly=!ig && section==='Requests';
const valid=()=>{
 const rows=match();
 return account() && rows.length===1 && rows[0].name===req.name &&
  (rows[0].text===req.text || (handoff && /^Message request accepted\./.test(rows[0].text)));
};
const fail=handoff?'TikTok could not verify the latest message in Primary. Nothing sent. Refresh the inbox.':'Conversation changed or unavailable. Nothing sent. Review it on the home server.';
const expired=()=>!(Date.now()/1000<req.expires);
if((section==='Requests' && req.acceptRequest!==true)||(!inspectHandoff&&!acceptOnly&&(!req.body||req.body.length>1000))||expired())return fail;
if(handoff)for(let i=0;i<20&&!valid()&&!expired();i++)await wait(250);
if(!valid()||expired())return fail;
match()[0].el.click();
await wait(1250);
let acceptedRequest=false;
const tikProfile=()=>all('a[href]').some(a=>!a.closest('[data-e2e=dm-new-conversation-item]')&&a.origin===origin&&a.pathname==='/@'+req.name);
const selected=()=>match().length===1 && (match()[0].el.getAttribute('aria-selected')==='true'||(!ig&&tikProfile()));
// Require the selected profile and the original inbound text outside the list
// before accepting a request. Never select a suggested recipient or second dialog.
const igProfile=()=>all('a[href^="/"]').filter(a=>!a.closest('[aria-label="Thread list"],[role=button]') && a.origin===origin && /^\/[a-z0-9._]+\/$/i.test(a.pathname) && a.innerText.split('\n').some(line=>clean(line)===req.name));
const original=()=>all('p,span,div').some(el=>!el.closest('[data-e2e=dm-new-conversation-item],[role=button],[aria-label="Thread list"],[contenteditable]')&&el.childElementCount===0&&clean(el.innerText)===req.text);
let acceptedProfile;
if(ig && section==='Requests'){
 const accept=all('button,[role=button]').filter(b=>b.getClientRects().length&&clean(b.innerText)==='Accept');
 if(accept.length) {
  if(accept.length!==1 || !valid() || !selected() || igProfile().length!==1 || !original() || Date.now()/1000>=req.expires)return fail;
  acceptedProfile=igProfile()[0].pathname;
  accept[0].click();await wait(1400);
  acceptedRequest=true;
 }
}
const verifiedBox=()=>{
 const boxes=all('[data-e2e=dm-new-chatbox]');
 if(boxes.length!==1)return null;
 const box=boxes[0],last=all('[data-e2e=dm-new-chat-item]',box).at(-1);
 // The sidebar may show a nickname. Bind it to the selected conversation
 // and require the last author's profile to match the chat's actual handle.
 const handle=clean(box.querySelector('[data-e2e=chat-uniqueid]')?.innerText);
 const nickname=clean(box.querySelector('[data-e2e=dm-new-chat-nickname]')?.innerText);
 const alias=match().length===1 && match()[0].el.getAttribute('aria-selected')==='true' && nickname===req.name;
 if(!last||!/^@[a-z0-9._]{1,30}$/i.test(handle)||(handle!=='@'+req.name&&!alias)||
    !all('a[href]',last).some(a=>a.origin===origin&&a.pathname==='/'+handle)||
    clean(last.querySelector('[data-e2e=dm-new-message-text]')?.innerText)!==req.text)return null;
 return box;
};
// TikTok removes the request on acceptance. Never type in this view.
if(acceptOnly){
 const accept=all('button,[role=button]').filter(b=>b.getClientRects().length&&clean(b.innerText)==='Accept');
 const box=verifiedBox();
 if(accept.length!==1||!valid()||!box||!box.contains(accept[0])||expired())return fail;
 accept[0].click();
 return 'tiktok:accepted';
}
if(handoff)for(let i=0;i<12&&!verifiedBox()&&!expired();i++)await wait(200);
const path=location.pathname;
const current=()=>location.origin===origin && location.pathname===path && (!acceptedProfile || (igProfile().length===1 && igProfile()[0].pathname===acceptedProfile && original())) && (valid() ||
 (ig && acceptedRequest && account() && original() && igProfile().length===1 && igProfile()[0].pathname===acceptedProfile && match().length===0)) &&
 (ig ? /^\/direct\/t\/\d+\/?$/.test(path) && all('a[href^="/"]').some(a=>!a.closest('[aria-label="Thread list"]')&&a.innerText.split('\n').some(line=>clean(line)===req.name)) :
 selected() && (!handoff || !!verifiedBox()));
const editors=all('[contenteditable="true"][role="textbox"], .public-DraftEditor-content[contenteditable="true"], main textarea').filter(el=>el.getClientRects().length);
if(!current()||expired()||editors.length!==1||(handoff&&!verifiedBox().contains(editors[0])))return fail;
const editor=editors[0],content=()=>String(editor.value??editor.innerText).trim();
// Reuse only an exact draft in a verified accepted TikTok conversation.
const reuse=handoff && content()!=='' && content()===(inspectHandoff?req.expected:req.body);
if(content()&&!reuse)return 'There is already a draft. Nothing sent.';
if(inspectHandoff&&!reuse)return 'ready';
if(!reuse){
 editor.focus();
 try {
  const transfer=new DataTransfer();
  transfer.setData('text/plain',req.body);
  editor.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer}));
 } catch {}
 await wait(180);
 if(!content()&&editor.isConnected&&current()&&document.activeElement===editor)document.execCommand('insertText',false,req.body);
 await wait(500);
}
const scope=handoff?verifiedBox():document;
if(!scope||!scope.contains(editor))return fail;
const send=all(ig?'button,[role=button]':'button,[role=button],[data-e2e="dm-new-send-button"],[data-e2e="dm-new-send-btn"],[data-e2e="message-send"]',scope).filter(b=>b.getClientRects().length&&!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&([b.getAttribute('aria-label'),clean(b.innerText)].includes('Send')||(!ig&&['dm-new-send-button','dm-new-send-btn','message-send'].includes(b.dataset.e2e))));
if(send.length!==1 || !editor.isConnected || content()!==(inspectHandoff?req.expected:req.body) || !current() || Date.now()/1000>=req.expires)return 'Draft could not be verified. Nothing sent. Check the home server.';
const control=send[0];
// WebKit's SVG send icon has no HTMLElement.click(). Dispatch exactly once.
const svgSend=!ig && control instanceof SVGElement && control.dataset.e2e==='dm-new-send-btn';
if(!svgSend && typeof control.click!=='function')return 'Send control unavailable. Nothing sent.';
if(inspectHandoff)return 'ready:matching-draft';
if(svgSend)control.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,view:window}));
else control.click();
await wait(1150);
return current()===false && match().length===1 && match()[0].text.replace(/^You:\s*/i,'')===clean(req.body) && !content() ? 'Reply appeared in the conversation. Delivery is unverified.' : 'Send attempted. Check the thread before retrying.';
