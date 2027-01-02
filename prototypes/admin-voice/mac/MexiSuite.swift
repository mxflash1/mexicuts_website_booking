import SwiftUI
import WebKit

// The corner uses the same local shader as the iPhone, even when the gateway is down.
final class Orb: NSButton {
    var open: (() -> Void)?
    var badge:NSColor? { didSet { dot.backgroundColor = badge?.cgColor } }
    var listening=false { didSet {
        if oldValue != listening { globe.evaluateJavaScript("window.energy?.('\(listening ? "listening" : "ready")')") }
    }}
    private let dot = CALayer()
    let globe = WKWebView()
    override init(frame:NSRect) {
        super.init(frame:frame)
        isBordered=false
        title=""
        target=self
        action=#selector(activate)
        wantsLayer=true
        globe.setValue(false,forKey:"drawsBackground")
        globe.frame=bounds
        addSubview(globe)
        dot.frame=CGRect(x:54,y:54,width:11,height:11)
        dot.cornerRadius=5.5
        dot.zPosition=2
        layer?.addSublayer(dot)
        let js = resource("AssistantOrb","js")
        globe.loadHTMLString("""
        <style>body{margin:0;background:transparent}canvas{width:100%;filter:drop-shadow(0 0 4px #ff2718aa)}</style>
        <canvas width="160" height="160"></canvas><script>
        \(js)
        window.energy=createOrb(document.querySelector('canvas'))
        </script>
        """,baseURL:nil)
    }
    required init?(coder:NSCoder){fatalError()}
    @objc func activate(){ open?() }
    override func hitTest(_ point:NSPoint)->NSView? { frame.contains(point) ? self : nil }
    override func acceptsFirstMouse(for event:NSEvent?) -> Bool { true }
}
func resource(_ name:String,_ ext:String)->String {
    try! String(contentsOf:Bundle.main.url(forResource:name,withExtension:ext)!,encoding:.utf8)
}
enum SuiteTheme {
    static let canvas = Color(red:22/255,green:20/255,blue:20/255)
    static let card = Color(red:30/255,green:26/255,blue:25/255)
    static let accent = Color(red:169/255,green:54/255,blue:50/255)
    static let peach = Color(red:1,green:0.72,blue:0.66)
}
enum Page:String,CaseIterable {
    case admin="Admin",studio="Studio",inbox="Inbox",assistant="Assistant"
    var icon:String {
        switch self {case .admin:"calendar";case .studio:"film";case .inbox:"tray";case .assistant:"waveform"}
    }
}
@MainActor final class SuiteRouter:ObservableObject {
    static let shared=SuiteRouter()
    @Published var page=Page.assistant
    @Published var ticket:String?
    let inbox=SuiteInbox()
}
private struct Web:NSViewRepresentable {
    let view:WKWebView
    func makeNSView(context:Context)->WKWebView { view }
    func updateNSView(_ v:WKWebView,context:Context){}
}
// These views never receive the desktop command bridge.
@MainActor final class Site:NSObject,WKNavigationDelegate,WKUIDelegate,ObservableObject {
    let url:URL
    let web:WKWebView
    @Published var failed=false
    init(studio:Bool){
        url=studio ? URL(string:"https://"+Shop.home.host!+"/studio.html")! : URL(string:"https://mexicuts.au/admin_mxcts2010.html")!
        let config=WKWebViewConfiguration()
        if studio {
            let css=String(decoding:try! JSONEncoder().encode(resource("StudioTheme","css")),as:UTF8.self)
            config.userContentController.addUserScript(WKUserScript(source:"const s=new CSSStyleSheet();s.replaceSync("+css+");document.adoptedStyleSheets=[...document.adoptedStyleSheets,s]",injectionTime:.atDocumentEnd,forMainFrameOnly:true,in:.defaultClient))
        }
        web=WKWebView(frame:.zero,configuration:config)
        super.init()
        web.navigationDelegate=self
        web.uiDelegate=self
    }
    func load(){failed=false;web.load(URLRequest(url:url))}
    func webView(_ view:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        guard let u=action.request.url else {decisionHandler(.cancel);return}
        if action.targetFrame?.isMainFrame == false || (action.targetFrame != nil && u.scheme=="https" && u.host==url.host && (u.port==nil || u.port==443) && u.path==url.path) {decisionHandler(.allow);return}
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated && ["https","mailto","sms","tel"].contains(u.scheme ?? "") {NSWorkspace.shared.open(u)}
    }
    func webView(_ view:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){if (error as NSError).code != NSURLErrorCancelled {failed=true}}
    func webViewWebContentProcessDidTerminate(_ view:WKWebView){failed=true}
    func webView(_ view:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){
        guard frame.isMainFrame,let window=view.window else {completionHandler(false);return}
        let alert=NSAlert();alert.messageText=message
        alert.addButton(withTitle:"Cancel");alert.addButton(withTitle:"Confirm")
        alert.beginSheetModal(for:window){completionHandler($0 == .alertSecondButtonReturn)}
    }
}
private struct SitePane:View {
    @ObservedObject var site:Site
    var body:some View {
        Web(view:site.web).onAppear{if site.web.url==nil {site.load()}}
            .onDisappear{site.web.pauseAllMediaPlayback()}
            .overlay{if site.failed {Button("Reconnect"){site.load()}}}
    }
}
struct DesktopSuite:View {
    @ObservedObject var router=SuiteRouter.shared
    let admin:Site
    let studio:Site
    let assistant:WKWebView
    let close:()->Void
    let changed:(Page)->Void
    var body:some View {
        VStack(spacing:0) {
            HStack(spacing:4) {
                Image(nsImage:NSImage(contentsOf:Bundle.main.url(forResource:"mark",withExtension:"png")!)!)
                    .resizable().frame(width:34,height:34).clipShape(RoundedRectangle(cornerRadius:7))
                ForEach(Page.allCases,id:\.self){ page in
                    Button {router.page=page} label:{
                        VStack(spacing:4) {
                            Image(systemName:page.icon).font(.system(size:16,weight:.medium))
                            Text(page.rawValue).font(.system(size:11,weight:.semibold))
                        }.frame(maxWidth:.infinity).frame(height:46).contentShape(Rectangle())
                            .background(router.page==page ? SuiteTheme.accent : Color.clear,in:RoundedRectangle(cornerRadius:6))
                    }.buttonStyle(.plain)
                }
                Button(action:close){Image(systemName:"chevron.down").frame(width:26,height:36).contentShape(Rectangle())}
                    .buttonStyle(.plain).help("Collapse to orb").keyboardShortcut(.escape,modifiers:[])
            }.padding(9).background(SuiteTheme.card)
            Divider()
            ZStack {
                Web(view:assistant).opacity(router.page == .assistant ? 1:0).allowsHitTesting(router.page == .assistant).accessibilityHidden(router.page != .assistant)
                switch router.page {
                case .admin: SitePane(site:admin)
                case .studio: SitePane(site:studio)
                case .inbox: InboxPane(inbox:router.inbox,router:router)
                case .assistant: EmptyView()
                }
            }.frame(maxWidth:.infinity,maxHeight:.infinity)
            if router.page == .assistant {
                HStack {
                    Spacer()
                    Button {
                        assistant.evaluateJavaScript("document.querySelector('.core:enabled')?.click()")
                    } label:{
                        Label("Hands-free",systemImage:"headphones")
                            .font(.system(size:14,weight:.semibold)).padding(.horizontal,16).frame(height:40)
                            .background(SuiteTheme.accent,in:Capsule())
                            .overlay(Capsule().stroke(SuiteTheme.peach.opacity(0.5)))
                    }.buttonStyle(.plain)
                }.padding(.horizontal,14).padding(.bottom,12)
            }
        }.background(SuiteTheme.canvas).preferredColorScheme(.dark).tint(SuiteTheme.peach)
        .clipShape(RoundedRectangle(cornerRadius:18))
        .overlay(RoundedRectangle(cornerRadius:18).stroke(.white.opacity(0.15)))
        .onChange(of:router.page){_,page in changed(page)}
    }
}
