import AppKit
import SwiftUI
import WebKit
import EventKit
import AVFoundation

final class Surface: NSWindow {
    override var canBecomeKey: Bool { true }
}
@MainActor final class Desktop: NSObject, WKScriptMessageHandlerWithReply, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, NSWindowDelegate {
    let home=URL(string:"https://moliveracervantes-k6xvkl2.tail4df70c.ts.net:8443/jarvis/")!
    let menu=NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
    var panel:Surface!
    let router = SuiteRouter.shared
    let admin = Site(studio:false)
    let studio = Site(studio:true)
    private var checking=false
    private var trace=[String]()
    func record(_ event:String) { if checking { trace.append(event) } }
    var view:WKWebView!
    var corner:NSPanel!
    let voice=CornerVoice()
    let hotkey=TalkKey()
    let caption=NSPanel(contentRect:.zero,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
    let label=NSTextField(wrappingLabelWithString:"")
    var expiry:Timer?
    var working=false
    var requestLabel = ""
    func requestState(_ state:String) {
        let states:[String:(String,String,NSColor?)] = [
            "idle":("", "waveform.circle.fill", nil),
            "sending":("Sending…", "arrow.up.circle", .systemGray),
            "working":("Received · Working", "hourglass", .systemCyan),
            "ready":("Reply ready · Open MexiSuite", "checkmark.circle.fill", .systemMint),
            "review":("Needs approval · Open MexiSuite", "hand.raised.fill", .systemOrange),
            "failed":("Check request · Open MexiSuite", "exclamationmark.circle", .systemOrange),
            "offline":("Connection lost · Checking again", "wifi.slash", .systemOrange),
            "unknown":("Receipt unavailable · Open MexiSuite", "questionmark.circle", .systemOrange)
        ]
        guard let (label,symbol,color) = states[state] else {return}
        requestLabel = label
        let hint = label.isEmpty ? "MexiSuite · Show or hide" : "MexiSuite · " + label
        menu.button?.image = NSImage(systemSymbolName:symbol,accessibilityDescription:hint)
        menu.button?.toolTip = hint
        if let orb = corner.contentView as? Orb {
            orb.badge = color
            orb.toolTip = hint
            orb.needsDisplay = true
        }
        if corner.isVisible && !voice.active && !working {feedback(label)}
    }
    func feedback(_ text:String) {
        expiry?.invalidate()
        let orb=corner.contentView as? Orb
        orb?.listening=voice.active;orb?.needsDisplay=true
        if text.isEmpty {caption.orderOut(nil);return}
        label.stringValue=String(text.prefix(230))
        let width=min(350,max(112,label.intrinsicContentSize.width+30))
        let height=min(156,ceil(label.cell!.cellSize(forBounds:NSRect(x:0,y:0,width:width-28,height:400)).height)+22)
        let x=corner.isVisible ? corner.frame.minX : panel.frame.maxX-82
        let y=corner.isVisible ? corner.frame.minY : panel.frame.minY+12
        caption.setFrame(NSRect(x:x-width-6,y:y+max(0,(68-height)/2),width:width,height:height),display:true)
        label.frame=NSRect(x:14,y:10,width:width-28,height:height-20)
        caption.orderFrontRegardless()
        if !voice.active && !working {
            expiry=Timer.scheduledTimer(withTimeInterval:7,repeats:false){[weak self] _ in
                MainActor.assumeIsolated {self?.caption.orderOut(nil)}
            }
        }
    }
    private var sessionID=UUID()
    private var following=false
    func stopSession(){
        sessionID=UUID();following=false
        voice.reset();feedback("")
        view.evaluateJavaScript("window.jarvisNativeState?.('idle')")
    }
    func resume(_ id:UUID){
        DispatchQueue.main.asyncAfter(deadline:.now()+0.3){[weak self] in
            guard let self,self.sessionID==id,self.following,self.panel.isVisible,self.panel.occlusionState.contains(.visible),!self.working,!self.voice.active else {return}
            self.voice.start(hold:false,followup:true)
        }
    }
    func talk(_ hold:Bool){
        guard !working else {feedback("Still working…");return}
        if voice.active {
            if hold {voice.held=true} else {voice.finish()}
            return
        }
        sessionID=UUID();following=false
        guard !view.isLoading, trusted(view.url) else {reload();feedback("Reconnecting · try again");return}
        view.evaluateJavaScript("window.jarvisPrepare?.()")
        voice.start(hold:hold)
    }
    func submit(_ data:Data, pushToTalk:Bool){
        let id=sessionID
        working=true
        if following {view.evaluateJavaScript("window.jarvisNativeState?.('thinking')")}
        feedback("Working…")
        view.callAsyncJavaScript("return await window.jarvisCapture(clip)",arguments:["clip":data.base64EncodedString()],in:nil,in:.page) { [weak self] result in
            guard let self else {return}
            self.working=false
            guard self.sessionID==id else {return}
            guard case let .success(value)=result,let response=value as? [String:Any] else {self.stopSession();self.feedback("Jarvis unavailable · retry");return}
            if response["expand"] as? Bool == true {self.feedback("");if !self.panel.isVisible || self.router.page != .assistant {self.show(preserve:true)}}
            else {self.feedback(response["message"] as? String ?? "")}
            self.following = !pushToTalk && self.panel.isVisible && response["resume"] as? Bool == true
            if self.following { self.view.evaluateJavaScript("window.jarvisNativeState?.('speaking')") }
            else {self.view.evaluateJavaScript("window.jarvisNativeState?.('idle')")}
            if let audio=response["audio"] as? String,let data=Data(base64Encoded:audio),
               self.voice.play(data,completed:{ [weak self] in self?.resume(id) }) {return}
            if self.following { self.resume(id) }
        }
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        menu.button?.image=NSImage(systemSymbolName:"waveform.circle.fill",accessibilityDescription:"Jarvis")
        menu.button?.target=self
        menu.button?.action = #selector(toggle)
        menu.button?.toolTip="MexiSuite · Show or hide"
        menu.button?.sendAction(on:[.leftMouseUp,.rightMouseUp])
        panel=Surface(contentRect:NSRect(x:0,y:0,width:420,height:740),styleMask:[.borderless],backing:.buffered,defer:false)
        corner=NSPanel(contentRect:NSRect(x:0,y:0,width:68,height:68),styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        for window in [panel! as NSWindow,corner!] {
            window.level = .floating
            window.isOpaque=false
            window.hasShadow=false
            window.backgroundColor = .clear
            window.hidesOnDeactivate=false
            window.isReleasedWhenClosed=false
            window.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary]
        }
        panel.hasShadow=true
        corner.level = .statusBar
        panel.delegate=self
        let orb=Orb(frame:corner.frame)
        orb.open={ [weak self] in self?.toggle() }
        caption.isOpaque=false;caption.backgroundColor = .clear;caption.hasShadow=false
        caption.level = .floating;caption.hidesOnDeactivate=false;caption.ignoresMouseEvents=true
        caption.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary]
        let box=NSView()
        box.wantsLayer=true;box.layer?.backgroundColor=NSColor(calibratedRed:0.16,green:0.10,blue:0.10,alpha:0.97).cgColor
        box.layer?.cornerRadius=13
        label.font = .systemFont(ofSize:14,weight:.medium);label.textColor = .white
        box.addSubview(label);caption.contentView=box
        voice.onPause={ [weak self] in self?.stopSession() }
        voice.status={ [weak self] message in
            guard let self else {return}
            if self.following && message=="Listening…" {
                self.feedback("")
                self.view.evaluateJavaScript("window.jarvisNativeState?.('listening')")
            } else {
                if self.following && !self.voice.active && message != "Working…" {self.stopSession()}
                self.feedback(message)
            }
        }
        voice.submit={ [weak self] in self?.submit($0,pushToTalk:$1) }
        hotkey.action={ [weak self] down in
            guard let self else {return}
            if down {self.talk(true)}
            else if self.voice.held {self.voice.finish()}
        }
        watchAppleRequests()
        let installed=hotkey.install()
        menu.button?.toolTip=installed ? "MexiSuite · Hold \(hotkey.label) to talk, release to send":"MexiSuite · Shortcut in use"
        if !installed { DispatchQueue.main.async {self.feedback("Shortcuts in use · open the orb to talk")} }

        else if !hotkey.hasCommandJ { DispatchQueue.main.async {self.feedback("⌘J is in use · hold ⌃⌥Space to talk")} }
        orb.toolTip=installed ? "Open MexiSuite · hold \(hotkey.label) and release to send" : "Open MexiSuite"
        orb.setAccessibilityLabel("Toggle MexiSuite")
        orb.setAccessibilityRole(.button)
        corner.contentView=orb
        let config=WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback=[]
        if #available(macOS 14.0, *) {config.preferences.inactiveSchedulingPolicy = .none}
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"jarvisDesktop")
        config.applicationNameForUserAgent="MexiSuiteDesktop/1"
        config.userContentController.addUserScript(WKUserScript(source:resource("AssistantOrb","js"),injectionTime:.atDocumentEnd,forMainFrameOnly:true,in:.defaultClient))
        view=WKWebView(frame:.zero,configuration:config)
        view.navigationDelegate=self;view.uiDelegate=self
        let host=NSHostingView(rootView:DesktopSuite(admin:admin,studio:studio,assistant:view,close:{[weak self] in self?.hide()},changed:{[weak self] page in self?.select(page)}))
        host.sizingOptions=[]
        panel.contentView=host
        NotificationCenter.default.addObserver(self,selector:#selector(position),name:NSApplication.didChangeScreenParametersNotification,object:nil)
        reload()
        hide()
        if CommandLine.arguments.contains("--suite-check") { Task { await checkSuite(orb) } }
        // A replacement ad-hoc build can lose its previous privacy grants.
        // Only bring up system prompts on an explicit setup launch.
        if CommandLine.arguments.contains("--restore-access") {
            Task {
                if AVCaptureDevice.authorizationStatus(for:.audio) == .notDetermined {
                    _ = await AVCaptureDevice.requestAccess(for:.audio)
                }
                _ = try? await JarvisApple.perform(["op":"authorize"])
            }
        }
        NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(suspendVoice),name:NSWorkspace.sessionDidResignActiveNotification,object:nil)
        NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(suspendVoice),name:NSWorkspace.willSleepNotification,object:nil)
        DistributedNotificationCenter.default().addObserver(self,selector:#selector(suspendVoice),name:Notification.Name("com.apple.screenIsLocked"),object:nil)
        if CommandLine.arguments.contains("--connect") { connectServices() }
    }
    // Explicit local smoke check. No microphone, customer records or outgoing actions.
    func checkSuite(_ orb:Orb) async {
        checking=true
        defer {checking=false}
        var checks=[String:Bool]()
        try? await Task.sleep(for:.seconds(3))
        if panel.isVisible {hide()}
        checks["collapsed"]=corner.isVisible && !panel.isVisible
        checks["cornerCanvas"]=(try? await orb.globe.evaluateJavaScript("typeof window.energy==='function'") as? Bool) == true
        checks["clickTarget"]=orb.hitTest(NSPoint(x:34,y:34)) === orb
        orb.performClick(nil)
        try? await Task.sleep(for:.seconds(3))
        checks["expanded"]=panel.isVisible && corner.isVisible && panel.frame.width<450 && panel.frame.minY>corner.frame.maxY
        checks["assistant"]=(try? await view.evaluateJavaScript("!!document.querySelector('#launcher .core:enabled canvas') && !document.querySelector('#hud') && typeof window.jarvisCapture==='function' && !document.documentElement.hasAttribute('data-orb-paused')") as? Bool) == true
        for page in [Page.admin,.studio,.inbox,.assistant] {
            if !panel.isVisible {show()}
            router.page=page
            try? await Task.sleep(for:.seconds(2))
            if page == .admin || page == .studio {
                let site = page == .admin ? admin : studio
                checks[page.rawValue+"Loaded"] = site.web.url?.host == site.url.host && !site.failed && site.web.window === panel
            }
            checks[page.rawValue]=panel.isVisible && router.page == page
            if page == .inbox {checks["inboxAPI"]=router.inbox.error.isEmpty && !router.inbox.loading}
        }
        if panel.isVisible {orb.performClick(nil)}
        checks["closed"]=corner.isVisible && !panel.isVisible
        let file=FileManager.default.temporaryDirectory.appendingPathComponent("mexisuite-desktop-check.json")
        try? JSONEncoder().encode(checks).write(to:file,options:.atomic)
        try? trace.joined(separator:" ").write(to:file.appendingPathExtension("trace"),atomically:true,encoding:.utf8)
    }
    @objc func suspendVoice(){hide();if working {reload()}}
    @objc func connectServices(){
        Task {
            _ = await AVCaptureDevice.requestAccess(for:.audio)
            _ = await agenda(true)
            feedback("Ask “What can you do?” to check connections")
        }
    }
    @objc func terminate(){NSApp.terminate(nil)}
    @objc func reload(){stopSession();view.load(URLRequest(url:home,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:20))}
    func windowShouldClose(_ sender:NSWindow)->Bool { hide();return false }
    func pauseAssistant(){
        stopSession()
        view.evaluateJavaScript("window.jarvisClosed?.();document.documentElement.setAttribute('data-orb-paused','')")
        view.setMicrophoneCaptureState(.none,completionHandler:nil)
    }
    func hide(caller:String = #function){
        record("hide-"+caller)
        pauseAssistant()
        panel.orderOut(nil)
        router.inbox.clear()
        position()
        corner.orderFrontRegardless()
        if !requestLabel.isEmpty {feedback(requestLabel)}
    }
    @objc func position() {
        guard let frame=(NSScreen.screens.first ?? NSScreen.main)?.visibleFrame else {return}
        corner.setFrameOrigin(NSPoint(x:frame.maxX-80,y:frame.minY+12))
        let w=min(426,frame.width-24), h=min(752,frame.height-104)
        panel.setFrame(NSRect(x:frame.maxX-w-14,y:frame.minY+90,width:w,height:h),display:true)
    }
    func select(_ page:Page) {
        guard panel.isVisible else {return}
        if page == .assistant {
            view.evaluateJavaScript("document.documentElement.removeAttribute('data-orb-paused');window.jarvisReveal?.()")
        } else {pauseAssistant()}
    }
    func applicationDidResignActive(_ notification:Notification){
        record("resigned")
        if panel.isVisible && panel.attachedSheet == nil { hide() }
    }
    func show(preserve:Bool=false,caller:String = #function){
        record("show-"+caller)
        feedback("")
        router.page = .assistant
        position()
        NSApp.activate(ignoringOtherApps:true)
        panel.makeKeyAndOrderFront(nil)
        panel.makeFirstResponder(view)
        if view.url == nil && !view.isLoading {reload()}
        select(.assistant)
        if !preserve {view.evaluateJavaScript("window.jarvisOpened?.()")}
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
        if panel.isVisible && router.page == .assistant {select(.assistant)}
        else {view.evaluateJavaScript("document.documentElement.setAttribute('data-orb-paused','')")}
    }
    @objc func toggle(){
        if NSApp.currentEvent?.type == .rightMouseUp {
            let choices=NSMenu()
            for (title,action) in [("Connect microphone & calendar",#selector(connectServices)),("Reload",#selector(reload)),("Quit Jarvis",#selector(terminate))] {
                choices.addItem(withTitle:title,action:action,keyEquivalent:"").target=self
            }
            choices.popUp(positioning:nil,at:NSEvent.mouseLocation,in:nil)
        } else if panel.isVisible { hide() } else { show() }
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool {
        if !checking {show()};return true
    }
    private var appleWatch:DispatchSourceFileSystemObject?
    // Only process atomic request files in the logged-in user's private Air directory.
    func watchAppleRequests(){
        let fm=FileManager.default
        let folder=fm.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/JarvisAir/agenda")
        do {try fm.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])} catch{return}
        let fd=Darwin.open(folder.path,O_EVTONLY)
        guard fd>=0 else {return}
        let watcher=DispatchSource.makeFileSystemObjectSource(fileDescriptor:fd,eventMask:.write,queue:.main)
        watcher.setCancelHandler {Darwin.close(fd)}
        watcher.setEventHandler {
            for entry in (try? fm.contentsOfDirectory(at:folder,includingPropertiesForKeys:nil)) ?? [] where entry.pathExtension=="request" {
                let base=entry.deletingPathExtension()
                guard UUID(uuidString:base.lastPathComponent) != nil,
                      let data=try? Data(contentsOf:entry),data.count<=16384,
                      let req=try? JSONDecoder().decode([String:String].self,from:data),
                      let op=req["op"],["read","status","event","reminder","complete"].contains(op),
                      let ts=Double(req["created"] ?? ""),abs(Date().timeIntervalSince1970-ts)<10,
                      (try? fm.removeItem(at:entry)) != nil else {continue}
                Task { @MainActor in
                    var result=(try? await JarvisApple.perform(req)) ?? ["error":"Check the Apple app before retrying."]
                    if op=="status" {
                        result["microphone"]=AVCaptureDevice.authorizationStatus(for:.audio) == .authorized ? "granted":"unavailable"
                        result["hotkey"]=self.hotkey.hasCommandJ || self.hotkey.hasAlternate
                        result["commandJ"]=self.hotkey.hasCommandJ
                        result["controlOptionSpace"]=self.hotkey.hasAlternate
                    }
                    if let json=try? JSONSerialization.data(withJSONObject:result){
                        try? json.write(to:base.appendingPathExtension("response"),options:.atomic)
                    }
                }
            }
        }
        appleWatch=watcher;watcher.resume()
    }
    private let store = EKEventStore()
    private func agenda(_ request: Bool) async -> [String:Any] {
        if request && EKEventStore.authorizationStatus(for:.event) == .notDetermined {
            _ = try? await store.requestFullAccessToEvents()
        }
        if request && EKEventStore.authorizationStatus(for:.reminder) == .notDetermined {
            _ = try? await store.requestFullAccessToReminders()
        }
        var result=[String:Any]()
        var calendar=Calendar(identifier:.gregorian)
        calendar.timeZone=TimeZone(identifier:"Australia/Brisbane")!
        let start=calendar.startOfDay(for:Date())
        let end=start.addingTimeInterval(7*86400)
        let formatter=DateFormatter()
        formatter.locale=Locale(identifier:"en_US_POSIX")
        formatter.timeZone=calendar.timeZone
        formatter.dateFormat="yyyy-MM-dd HH:mm"
        if EKEventStore.authorizationStatus(for:.event) == .fullAccess {
            let query=store.predicateForEvents(withStart:start,end:end,calendars:nil)
            result["eventList"]=store.events(matching:query).map { event in
                ["title":event.title ?? "Untitled","start":formatter.string(from:event.startDate),"end":formatter.string(from:event.endDate),"allDay":event.isAllDay ? "yes":"no"]
            }
        }
        if EKEventStore.authorizationStatus(for:.reminder) == .fullAccess {
            let query=store.predicateForIncompleteReminders(withDueDateStarting:nil,ending:end,calendars:nil)
            let reminders:[EKReminder]=await withCheckedContinuation { continuation in
                store.fetchReminders(matching:query) { continuation.resume(returning:$0 ?? []) }
            }
            result["reminderList"]=reminders.compactMap { reminder -> [String:String]? in
                guard let parts=reminder.dueDateComponents, let d=calendar.date(from:parts) else {return nil}
                return ["title":reminder.title ?? "Reminder","due":String(formatter.string(from:d).prefix(parts.hour == nil ? 10:16))]
            }
        }
        return result
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping (Any?,String?)->Void) {
        guard message.frameInfo.isMainFrame, trusted(message.frameInfo.request.url), message.webView === view,
              let command=message.body as? String else { replyHandler(nil,"Untrusted command");return }
        if command=="agenda" || command=="agenda-refresh" {
            Task { replyHandler(await agenda(command=="agenda"),nil) }
            return
        }
        if command.hasPrefix("request:") {
            requestState(String(command.dropFirst(8)))
            replyHandler(true,nil)
            return
        }
        if command.hasPrefix("caption:") && working {feedback(String(command.dropFirst(8)));replyHandler(true,nil);return}
        if command=="end-session" {stopSession();replyHandler(true,nil);return}
        if command=="reveal" {if !panel.isVisible || router.page != .assistant {show(preserve:true)};replyHandler(true,nil);return}
        if command=="corner" {hide();replyHandler(true,nil);return}
        guard command.hasPrefix("open:"), command.count<100 else {replyHandler(false,nil);return}
        let key=String(command.dropFirst(5)).lowercased()
        let name=["chrome":"google chrome","settings":"system settings","vs code":"visual studio code","ob sidian":"obsidian","obsidian md":"obsidian","up city and":"obsidian"][key] ?? key
        let fm=FileManager.default
        let paths=["/Applications","/System/Applications","/System/Applications/Utilities",fm.homeDirectoryForCurrentUser.path+"/Applications"]
        for path in paths {
            guard let list=try? fm.contentsOfDirectory(atPath:path),
                  let item=list.first(where:{$0.lowercased()==name+".app"}) else {continue}
            let url=URL(fileURLWithPath:path).appendingPathComponent(item)
            guard Bundle(url:url)?.bundleIdentifier != Bundle.main.bundleIdentifier else {break}
            NSWorkspace.shared.openApplication(at:url,configuration:.init()) { app,_ in
                DispatchQueue.main.async {
                    replyHandler(app != nil,nil)
                    if app != nil {self.hide()}
                }
            }
            return
        }
        replyHandler(false,nil)
    }
    func trusted(_ url:URL?)->Bool {
        guard let url else{return false}
        return url.scheme=="https" && url.host==home.host && url.port==home.port && url.path.hasPrefix("/jarvis")
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        if trusted(action.request.url) && action.targetFrame != nil {decisionHandler(.allow);return}
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated, let url=action.request.url,url.scheme=="https"{NSWorkspace.shared.open(url)}
    }
    func webView(_ webView:WKWebView,requestMediaCapturePermissionFor origin:WKSecurityOrigin,initiatedByFrame frame:WKFrameInfo,type:WKMediaCaptureType,decisionHandler:@escaping(WKPermissionDecision)->Void){
        decisionHandler(type == .microphone && frame.isMainFrame && trusted(frame.request.url) && origin.host==home.host && origin.port==home.port && origin.protocol=="https" ? .prompt : .deny)
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){
        guard frame.isMainFrame,trusted(frame.request.url) else {completionHandler(false);return}
        let alert=NSAlert()
        alert.messageText=message
        alert.addButton(withTitle:"Cancel");alert.addButton(withTitle:"Confirm")
        alert.beginSheetModal(for:panel){response in completionHandler(response == .alertSecondButtonReturn)}
    }
}
MainActor.assumeIsolated {
let app=NSApplication.shared
let desktop=Desktop()
app.delegate=desktop
app.setActivationPolicy(.accessory)
withExtendedLifetime(desktop) { app.run() }
}
