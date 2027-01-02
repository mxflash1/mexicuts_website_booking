import Carbon
import Cocoa
import SQLite3
import WebKit

let home = FileManager.default.homeDirectoryForCurrentUser
let queue = home.appendingPathComponent(".local/share/mexicuts-voice/inbox")
let permission = "On the home server, enable Jarvis Inbox in System Settings → Privacy & Security → Full Disk Access, then quit Jarvis Inbox and ask again."
func recent(_ check: Bool) -> String {
    var db: OpaquePointer?
    defer { sqlite3_close(db) }
    guard sqlite3_open_v2(home.appendingPathComponent("Library/Messages/chat.db").path, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else { return permission }
    var stmt: OpaquePointer?
    defer { sqlite3_finalize(stmt) }
    let sql = """
    SELECT coalesce(nullif(c.display_name,''),c.chat_identifier),m.is_from_me,h.id,m.text,
           datetime(m.date/1000000000+978307200,'unixepoch','localtime')
    FROM message m JOIN chat_message_join j ON j.message_id=m.ROWID
    JOIN chat c ON c.ROWID=j.chat_id LEFT JOIN handle h ON m.handle_id=h.ROWID
    WHERE m.service='iMessage' AND m.item_type=0 ORDER BY m.date DESC LIMIT 8
    """
    guard sqlite3_prepare_v2(db,sql,-1,&stmt,nil) == SQLITE_OK else { return "The server Messages database could not be queried." }
    func col(_ n: Int32) -> String { sqlite3_column_text(stmt,n).map { String(cString:$0) } ?? "" }
    var lines = [String]()
    while true {
        let rc = sqlite3_step(stmt)
        if rc == SQLITE_DONE { break }
        guard rc == SQLITE_ROW else { return "Messages is busy. Try again shortly." }
        if check { return "iMessage history is readable." }
        let sender = col(1) == "1" ? "Me → " + col(0) : (col(2).isEmpty ? col(0) : col(2))
        let body = col(3)
        lines.append(col(4) + " · " + sender + "\n" + (body.isEmpty ? "[Open Messages for formatted text or attachments]" : String(body.prefix(400))))
    }
    return lines.isEmpty ? "No synced iMessages found on the home server." : lines.joined(separator:"\n\n")
}

// Messages sometimes leaves text NULL. Read only the first typedstream
// NSString payload, without instantiating objects from an incoming archive.
func attributedMessage(_ data:Data) -> String {
    guard data.starts(with:[4,11]+Array("streamtyped".utf8)),
          let marker=data.range(of:Data([0x84,1,0x2b])), marker.upperBound < data.count else {return ""}
    var i=marker.upperBound
    var length=Int(data[i])
    i+=1
    if length==0x81 {
        guard i+2<=data.count else{return ""}
        length=Int(data[i])+256*Int(data[i+1])
        i+=2
    } else if length>=0x80 {return ""}
    guard length>0, i+length<=data.count,
          let value=String(data:data[i..<(i+length)],encoding:.utf8) else{return ""}
    return value.replacingOccurrences(of:"\u{fffc}",with:"").trimmingCharacters(in:.whitespacesAndNewlines)
}

// Read only the newest item per direct conversation. Never treat group,
// attachment-only, system, outgoing or non-phone threads as reply targets.
func directItems() -> [[String:Any]]? {
    var db:OpaquePointer?
    defer { sqlite3_close(db) }
    guard sqlite3_open_v2(home.appendingPathComponent("Library/Messages/chat.db").path,&db,SQLITE_OPEN_READONLY,nil)==SQLITE_OK else{return nil}
    sqlite3_busy_timeout(db,500)
    let sql = """
    SELECT c.chat_identifier,m.guid,m.text,m.is_from_me,m.date,m.item_type,m.service,h.id,m.attributedBody,m.associated_message_type
    FROM message m JOIN chat_message_join j ON j.message_id=m.ROWID
    JOIN chat c ON c.ROWID=j.chat_id LEFT JOIN handle h ON h.ROWID=m.handle_id
    WHERE c.style=45 AND m.date > (strftime('%s','now')-978307200-86400)*1000000000
    AND (SELECT count(*) FROM chat_handle_join s WHERE s.chat_id=c.ROWID)=1
    ORDER BY m.date DESC LIMIT 500
    """
    var stmt:OpaquePointer?
    guard sqlite3_prepare_v2(db,sql,-1,&stmt,nil)==SQLITE_OK else{return nil}
    defer { sqlite3_finalize(stmt) }
    func field(_ i:Int32)->String { sqlite3_column_text(stmt,i).map{String(cString:$0)} ?? "" }
    var rows=[[String:Any]](), seen=Set<String>()
    while true {
        let rc=sqlite3_step(stmt)
        if rc==SQLITE_DONE {return rows}
        guard rc==SQLITE_ROW else{return nil}
        let target=field(0)
        guard target.range(of:#"^\+[1-9][0-9]{6,14}$"#,options:.regularExpression) != nil,
              seen.insert(target).inserted,!field(1).isEmpty else{continue}
        var text=field(2)
        if text.isEmpty, field(3)=="0", let blob=sqlite3_column_blob(stmt,8) {
            text=attributedMessage(Data(bytes:blob,count:Int(sqlite3_column_bytes(stmt,8))))
        }
        let inbound = sqlite3_column_int(stmt,9)==0 && field(3)=="0" && field(5)=="0" && field(6)=="iMessage" && field(7)==target && !text.isEmpty
        rows.append(["key":target,"name":target,"messageId":field(1),"outgoing":!inbound,
                     "text":inbound ? String(text.prefix(800)) : " ",
                     "created":sqlite3_column_double(stmt,4)/1000000+978307200000,"time":"recent"])
    }
}

// Pass both values as Apple event data, never as executable script text.
func messages(_ recipient: String, _ body: String, _ expires: Double) -> String {
    let source = """
    on dispatchmessage(targetID, messageText, validUntil)
        with timeout of 8 seconds
        tell application "Messages"
            set acct to first account whose service type is iMessage and enabled is true
            if connection status of acct is not connected then return "Check iMessage sign-in on the home server."
            if targetID is "" then return "Messages automation is ready."
            if (current date) is greater than validUntil then return "Preview expired. Ask again."
            send messageText to participant targetID of acct
            return "Submitted to Messages on the home server. Delivery is unverified."
        end tell
        end timeout
    end dispatchmessage
    """
    var error: NSDictionary?
    guard let script = NSAppleScript(source:source), script.compileAndReturnError(&error) else { return "Messages script unavailable." }
    let ev = NSAppleEventDescriptor(eventClass:AEEventClass(kASAppleScriptSuite),eventID:AEEventID(kASSubroutineEvent),targetDescriptor:nil,returnID:AEReturnID(kAutoGenerateReturnID),transactionID:AETransactionID(kAnyTransactionID))
    ev.setParam(NSAppleEventDescriptor(string:"dispatchmessage"),forKeyword:AEKeyword(keyASSubroutineName))
    let args = NSAppleEventDescriptor.list()
    args.insert(NSAppleEventDescriptor(string:recipient),at:1)
    args.insert(NSAppleEventDescriptor(string:body),at:2)
    let now = Date()
    guard expires > now.timeIntervalSince1970 else { return "Request expired." }
    args.insert(NSAppleEventDescriptor(date:Date(timeIntervalSince1970:expires)),at:3)
    ev.setParam(args,forKeyword:AEKeyword(keyDirectObject))
    return script.executeAppleEvent(ev,error:&error).stringValue ?? "Check Jarvis Inbox → Messages under Automation and your iMessage sign-in on the home server. Check Messages before retrying."
}

final class Inbox: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var windows = [String:NSWindow]()
    var checking = false
    func automate(_ to:String, _ body:String, _ expires:Double, _ reply:@escaping (String)->Void) {
        let help = "Allow Jarvis Inbox to control Messages on the home server. Check System Settings → Privacy & Security → Automation."
        guard !checking else { reply(help); return }
        checking = true
        var answered = false
        DispatchQueue.main.asyncAfter(deadline:.now()+2) {
            if !answered { answered = true; reply(help) }
        }
        DispatchQueue.global().async {
            let target = NSAppleEventDescriptor(bundleIdentifier:"com.apple.MobileSMS")
            let result = AEDeterminePermissionToAutomateTarget(target.aeDesc,typeWildCard,typeWildCard,to.isEmpty)
            DispatchQueue.main.async {
                self.checking = false
                guard !answered else { return }
                answered = true
                guard result == noErr else { reply(help); return }
                reply(messages(to,body,expires))
            }
        }
    }
    var watcher: DispatchSourceFileSystemObject?
    func applicationDidFinishLaunching(_ note:Notification) {
        let fd = open(queue.path,O_EVTONLY)
        guard fd >= 0 else { NSApp.terminate(nil); return }
        let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor:fd,eventMask:.write,queue:.main)
        source.setEventHandler { self.scan() }
        source.setCancelHandler { close(fd) }
        watcher = source
        source.resume()
        scan()
    }
    func scan() {
        let fm = FileManager.default
        for file in (try? fm.contentsOfDirectory(at:queue,includingPropertiesForKeys:nil)) ?? [] {
            guard file.pathExtension == "request", UUID(uuidString:file.deletingPathExtension().lastPathComponent) != nil,
                  let data = try? Data(contentsOf:file), (try? fm.removeItem(at:file)) != nil,
                  let req = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
                  let expires = req["expires"] as? Double, expires > Date().timeIntervalSince1970,
                  let platform = req["platform"] as? String, let op = req["op"] as? String else { continue }
            let reply: (String)->Void = { text in
                if Date().timeIntervalSince1970 < expires {
                    try? Data(text.utf8).write(to:file.deletingPathExtension().appendingPathExtension("reply"),options:.atomic)
                }
            }
            let body = req["body"] as? String ?? ""
            if platform == "iMessage" {
                if op == "scanSocial" || op == "sendSocial" {
                    guard let rows=directItems() else { reply("unavailable");continue }
                    if op=="scanSocial" {
                        if let data=try? JSONSerialization.data(withJSONObject:rows) { reply(String(decoding:data,as:UTF8.self)) }
                        else {reply("unavailable")}
                    } else if let key=req["key"] as? String,let id=req["messageId"] as? String,
                       !body.isEmpty,body.count<=1000,rows.contains(where:{
                           $0["key"] as? String == key && $0["messageId"] as? String == id &&
                           $0["outgoing"] as? Bool == false && $0["text"] as? String == req["text"] as? String
                       }) {
                        automate(key,body,expires,reply)
                    } else {reply("Conversation changed. Nothing sent.")}
                    continue
                }
                if op == "read" { reply(recent(false)) }
                if op == "connect" {
                    if NSRunningApplication.runningApplications(withBundleIdentifier:"com.apple.MobileSMS").isEmpty {
                        NSWorkspace.shared.open(URL(fileURLWithPath:"/System/Applications/Messages.app"))
                    }
                    let status = recent(true)
                    if status == permission {
                        NSWorkspace.shared.activateFileViewerSelecting([Bundle.main.bundleURL])
                        NSWorkspace.shared.open(URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles")!)
                    }
                    automate("","",expires) { reply(status + " " + $0) }
                }
                if op == "send", let to = req["to"] as? String, !to.isEmpty, !body.isEmpty {
                    automate(to,body,expires,reply)
                }
            } else if ["Instagram","TikTok"].contains(platform) {
                if platform == "Instagram", ["inspectPost","applyPost"].contains(op) {
                    instagramPost(req, reply)
                } else if ["inspectSocial","scanSocial","sendSocial"].contains(op) {
                    monitor(platform,op,req,reply)
                } else { social(platform,op,body,reply) }
            }
        }
    }
    // Separate view in the signed-in Instagram session. Never navigate a DM monitor.
    var inspectingPost = false
    func instagramPost(_ req:[String:Any], _ reply:@escaping(String)->Void) {
        guard !inspectingPost, let path = req["path"] as? String,
              path.range(of:"^/(reel|p)/[A-Za-z0-9_-]{5,32}/$",options:.regularExpression) != nil,
              let url = URL(string:"https://www.instagram.com" + path),
              let resource = Bundle.main.url(forResource:"InstagramPost",withExtension:"js"),
              let script = try? String(contentsOf:resource,encoding:.utf8),
              let expires = req["expires"] as? Double else { reply("unavailable"); return }
        inspectingPost = true
        let config = WKWebViewConfiguration()
        config.preferences.inactiveSchedulingPolicy = .none
        let web = WKWebView(frame:NSRect(x:0,y:0,width:1200,height:900),configuration:config)
        let host = NSWindow(contentRect:web.frame,styleMask:.borderless,backing:.buffered,defer:false)
        host.isReleasedWhenClosed = false
        host.ignoresMouseEvents = true
        host.alphaValue = 0
        host.contentView = web
        host.orderBack(nil)
        var done = false
        func finish(_ text:String) {
            guard !done else {return}
            done = true
            self.inspectingPost = false
            web.stopLoading()
            host.close()
            reply(text)
        }
        func inspect() {
            guard !done else {return}
            if web.url == nil || (path.hasPrefix("/p/") ? web.isLoading : web.estimatedProgress < 0.5) {
                DispatchQueue.main.asyncAfter(deadline:.now()+0.2,execute:inspect)
                return
            }
            guard web.url?.host == url.host else {finish("unavailable");return}
            web.callAsyncJavaScript(script,arguments:["req":req],in:nil,in:.defaultClient) { result in
                guard case let .success(value) = result, let text = value as? String else {finish("unavailable");return}
                finish(text)
            }
        }
        web.load(URLRequest(url:url))
        DispatchQueue.main.asyncAfter(deadline:.now()+0.4,execute:inspect)
        DispatchQueue.main.asyncAfter(deadline:.now()+max(0,expires-Date().timeIntervalSince1970-0.5)) {finish("timeout")}
    }
    var monitors = [String:WKWebView]()
    func monitor(_ platform:String,_ op:String,_ req:[String:Any],_ reply:@escaping(String)->Void) {
        let ig = platform == "Instagram"
        let url = URL(string:ig ? "https://www.instagram.com/direct/inbox/" : "https://www.tiktok.com/messages")!
        let section=req["section"] as? String ?? "Primary"
        guard (ig ? ["Primary","General","Requests"] : ["Primary","Requests"]).contains(section) else {reply("unavailable");return}
        let channel=platform+section
        guard let web = monitors[channel] else {
            let config = WKWebViewConfiguration()
            config.preferences.inactiveSchedulingPolicy = .none
            let web = WKWebView(frame:NSRect(x:0,y:0,width:1100,height:780),configuration:config)
            // Attach the monitor so virtualised inboxes render their rows.
            let host = NSWindow(contentRect:web.frame,styleMask:.borderless,backing:.buffered,defer:false)
            host.isReleasedWhenClosed=false
            host.ignoresMouseEvents=true
            host.alphaValue=0
            host.contentView=web
            host.orderBack(nil)
            windows[channel+"Monitor"]=host
            web.navigationDelegate = self
            monitors[channel] = web
            web.load(URLRequest(url:url))
            reply("loading")
            return
        }
        guard !web.isLoading, web.url?.host == url.host,
              let path = Bundle.main.url(forResource:"Social",withExtension:"js"),
              let script = try? String(contentsOf:path,encoding:.utf8) else {reply("unavailable");return}
        web.callAsyncJavaScript(script,arguments:["origin":"https://" + url.host!, "ig":ig,"op":op,"req":req],in:nil,in:.defaultClient) { result in
            guard case let .success(value) = result,let text = value as? String,!text.isEmpty else {reply("unavailable");return}
            reply(text)
        }
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView) { webView.reload() }
    func social(_ platform:String,_ op:String,_ body:String,_ reply:@escaping(String)->Void) {
        let ig = platform == "Instagram"
        let url = URL(string:ig ? "https://www.instagram.com/direct/inbox/" : "https://www.tiktok.com/messages")!
        if op == "connect" {
            let win = windows[platform] ?? NSWindow(contentRect:NSRect(x:100,y:100,width:1060,height:720),styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
            if windows[platform] == nil {
                win.title = platform + " · Jarvis Inbox"
                win.isReleasedWhenClosed = false
                win.contentView = WKWebView()
                windows[platform] = win
            }
            (win.contentView as? WKWebView)?.load(URLRequest(url:url))
            win.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps:true)
            reply("Opened " + platform + " on the home server. Sign in and select the conversation there.")
            return
        }
        let help = "Say Connect " + platform + " on Jarvis, then sign in and select a conversation in Jarvis Inbox on the home server."
        guard let win = windows[platform], win.isVisible, let web = win.contentView as? WKWebView,
              web.url?.host == url.host, !web.isLoading else { reply(help); return }
        web.callAsyncJavaScript(Self.thread,arguments:["origin": "https://" + url.host!, "ig":ig,"body":body],in:nil,in:.defaultClient) { result in
            guard case let .success(value) = result, let text = value as? String, !text.isEmpty else { reply(help); return }
            reply(text)
        }
    }
    static let thread = #"""
    if(location.origin !== origin || !(ig ? /^\/direct\/t\/\d+\/?$/.test(location.pathname) : /^\/messages\/?$/.test(location.pathname))) return '';
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
    const editors = [...document.querySelectorAll('[contenteditable="true"][role="textbox"], .public-DraftEditor-content[contenteditable="true"], main textarea')].filter(visible);
    if(editors.length !== 1) return '';
    const editor = editors[0];
    const rows = [...document.querySelectorAll(ig ? 'main [role="grid"] [role="row"], [role="main"] [role="grid"] [role="row"]' : '[data-e2e="chat-item"]')].filter(visible);
    // Instagram also renders ungridded bubbles with a separate action toolbar.
    // Stop at the first text-bearing wrapper, never the whole inbox or composer.
    if (ig && !rows.length) {
        const marker = '[aria-label="Message actions"]';
        for (const actions of document.querySelectorAll(marker)) {
            for (let node = actions.parentElement; node && node !== document.body; node = node.parentElement) {
                if (node.contains(editor) || node.querySelectorAll(marker).length !== 1 ||
                    node.querySelector('input,[role="listbox"],[role="navigation"]')) break;
                if (visible(node) && node.innerText.trim()) { rows.push(node); break; }
            }
        }
    }
    if(!rows.length) return 'I couldn’t identify the open thread. Check Jarvis Inbox on the home server.';
    if(!body) return rows.slice(-8).map(row => row.innerText.trim().slice(0,400)).filter(Boolean).join('\n\n');
    const content = () => (editor.value ?? editor.innerText).trim();
    if(content()) return 'There is already a draft. I left it unchanged.';
    editor.focus();
    // Draft.js handles paste via its own state. Direct DOM edits can break the thread.
    const transfer = new DataTransfer();
    transfer.setData('text/plain',body);
    const accepted = !editor.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:transfer}));
    if(!accepted && !content() && ig) document.execCommand('insertText',false,body);
    await new Promise(resolve => setTimeout(resolve,450));
    return editor.isConnected && content() === body ? 'Draft placed in the open conversation on the home server. Check the recipient and press Send there.' : 'Could not verify the draft. Check the open conversation on the home server.';
    """#
}
let delegate = Inbox()
let app = NSApplication.shared
app.delegate = delegate
app.run()
