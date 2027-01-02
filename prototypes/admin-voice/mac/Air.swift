import AppKit
import ApplicationServices

struct Request: Decodable { let op: String; let value: String; let app: String? }
struct Failure: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}
let apps = ["safari":"com.apple.Safari", "chrome":"com.google.Chrome", "finder":"com.apple.finder",
            "notes":"com.apple.Notes", "calendar":"com.apple.iCal", "reminders":"com.apple.reminders",
            "mail":"com.apple.mail", "music":"com.apple.Music", "messages":"com.apple.MobileSMS",
            "textedit":"com.apple.TextEdit", "obsidian":"md.obsidian", "xcode":"com.apple.dt.Xcode",
            "visual studio code":"com.microsoft.VSCode", "shortcuts":"com.apple.shortcuts",
            "photos":"com.apple.Photos", "maps":"com.apple.Maps", "settings":"com.apple.systempreferences",
            "calculator":"com.apple.calculator", "preview":"com.apple.Preview"]
func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var result: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element,name as CFString,&result) == .success else { return nil }
    return result
}
func execute(_ req: Request) throws -> String {
    let workspace = NSWorkspace.shared
    let current = workspace.frontmostApplication
    let name = current?.localizedName ?? "Unknown"
    let canControl = AXIsProcessTrusted()
    switch req.op {
    case "status": return "MacBook Air online. Front app: \(name). Accessibility " + (canControl ? "enabled." : "off.")
    case "permission":
        _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt":true] as CFDictionary)
        return canControl ? "Accessibility enabled." : "Allow Jarvis Air in System Settings > Privacy & Security > Accessibility."
    case "open":
        guard let id=apps[req.value.lowercased()], let url=workspace.urlForApplication(withBundleIdentifier:id), workspace.open(url) else { throw Failure("Application unavailable on the Air.") }
        return "Opened \(req.value) on the Air."
    case "search":
        var url=URLComponents(string:"https://www.google.com/search")!
        url.queryItems=[URLQueryItem(name:"q",value:req.value)]
        guard let search=url.url, workspace.open(search) else { throw Failure("Could not open search.") }
        return "Opened the search on the Air."
    case "type","click":
        guard canControl, let current, name==req.app, let bundle=current.bundleIdentifier,
              apps.values.contains(bundle), !["com.apple.systempreferences","com.apple.shortcuts","com.apple.dt.Xcode","com.microsoft.VSCode"].contains(bundle)
        else { throw Failure("Check Accessibility and the active app on the Air, then ask again.") }
        let ax=AXUIElementCreateApplication(current.processIdentifier)
        AXUIElementSetMessagingTimeout(ax,0.5)
        if req.op=="type" {
            guard let field=attribute(ax,kAXFocusedUIElementAttribute) else { throw Failure("Select a text field first.") }
            let element=field as! AXUIElement
            guard ["AXTextArea","AXTextField","AXComboBox"].contains(attribute(element,kAXRoleAttribute) as? String ?? ""),
                  attribute(element,kAXSubroleAttribute) as? String != "AXSecureTextField",
                  workspace.frontmostApplication?.processIdentifier==current.processIdentifier,
                  AXUIElementSetAttributeValue(element,kAXSelectedTextAttribute as CFString,req.value as CFString) == .success
            else { throw Failure("Select a supported, non-password text field first.") }
            return "Inserted text in \(name)."
        }
        guard let window=attribute(ax,kAXFocusedWindowAttribute) else { throw Failure("Choose a window on the Air.") }
        var stack=[window as! AXUIElement], hits=[AXUIElement](), count=0
        while let node=stack.popLast() {
            count += 1
            guard count<=900 else { throw Failure("Too many controls. Choose a smaller window.") }
            if ["AXButton","AXLink"].contains(attribute(node,kAXRoleAttribute) as? String ?? ""),
               [kAXTitleAttribute,kAXDescriptionAttribute].contains(where: { (attribute(node,$0) as? String)?.lowercased()==req.value.lowercased() }) { hits.append(node) }
            stack += attribute(node,kAXChildrenAttribute) as? [AXUIElement] ?? []
        }
        guard hits.count==1, workspace.frontmostApplication?.processIdentifier==current.processIdentifier,
              AXUIElementPerformAction(hits[0],kAXPressAction as CFString) == .success else { throw Failure("I need one matching button or link in the same app.") }
        return "Pressed \(req.value) in \(name)."
    default: throw Failure("Unsupported Mac command.")
    }
}
if let id=CommandLine.arguments.last, UUID(uuidString:id) != nil {
    let dir=FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/JarvisAir/"+id)
    var response: [String:String]
    do {
        let req=try JSONDecoder().decode(Request.self,from:Data(contentsOf:dir.appendingPathComponent("request.json")))
        response=["message":try execute(req),"app":NSWorkspace.shared.frontmostApplication?.localizedName ?? "", "access":AXIsProcessTrusted() ? "yes":"no"]
    } catch { response=["error":error.localizedDescription] }
    try? JSONEncoder().encode(response).write(to:dir.appendingPathComponent("reply.json"),options:.atomic)
}
