import AppKit
import EventKit

// Launched as its own app so macOS grants Calendar and Reminders to this helper alone.
#if !JARVIS_DESKTOP
@main
#endif
struct JarvisApple {
    static let zone = TimeZone(identifier: "Australia/Brisbane")!
    static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c
    }
    static func stamp(_ date: Date?) -> String {
        guard let date else { return "" }
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = zone
        format.dateFormat = "yyyy-MM-dd HH:mm"
        return format.string(from: date)
    }
    static func parse(_ s: String?) -> Date? {
        guard let s else { return nil }
        return ISO8601DateFormatter().date(from: s)
    }
    static func access(_ type: EKEntityType) -> String {
        switch EKEventStore.authorizationStatus(for: type) {
        case .fullAccess: return "granted"
        case .notDetermined: return "pending"
        default: return "denied"
        }
    }
    static func revision(_ r: EKReminder) -> String {
        String(r.lastModifiedDate?.timeIntervalSince1970 ?? 0)
    }
    @MainActor static func perform(_ p: [String:String]) async throws -> [String:Any] {
        let store = EKEventStore()
        let op = p["op"] ?? ""
        if op == "authorize" {
            if access(.event) == "pending" { _ = try? await store.requestFullAccessToEvents() }
            if access(.reminder) == "pending" { _ = try? await store.requestFullAccessToReminders() }
        }
        var output: [String:Any] = ["events":access(.event), "reminders":access(.reminder)]
        if op == "status" || op == "authorize" { return output }
        let title = p["title"] ?? ""
        if op == "read" {
            guard let start = parse(p["start"]), let end = parse(p["end"]), end > start, end.timeIntervalSince(start) <= 32*86400 else { return ["error":"Invalid date range."] }
            if access(.event) == "granted" {
                output["eventList"] = store.events(matching:store.predicateForEvents(withStart:start,end:end,calendars:nil)).sorted{$0.startDate < $1.startDate}.map { e in
                    ["title":e.title ?? "Untitled","start":stamp(e.startDate),"end":stamp(e.endDate),"allDay":e.isAllDay ? "yes":"no","list":e.calendar.title]
                }
            }
            if access(.reminder) == "granted" {
                let items: [EKReminder] = await withCheckedContinuation { continuation in
                    store.fetchReminders(matching:store.predicateForIncompleteReminders(withDueDateStarting:nil,ending:nil,calendars:nil)) { results in continuation.resume(returning:results ?? []) }
                }
                output["reminderList"] = items.map { r in
                    var parts = r.dueDateComponents
                    parts?.calendar = calendar
                    let due = stamp(parts?.date)
                    return ["title":r.title ?? "", "due":parts?.hour == nil ? String(due.prefix(10)):due,"list":r.calendar.title,"id":r.calendarItemIdentifier,"revision":revision(r)]
                }
            }
            if access(.event) == "granted" { output["eventDefault"] = store.defaultCalendarForNewEvents?.title ?? "" }
            if access(.reminder) == "granted" { output["reminderDefault"] = store.defaultCalendarForNewReminders()?.title ?? "" }
            return output
        }
        guard !title.isEmpty, let list = p["list"], !list.isEmpty else { return ["error":"Missing title or list."] }
        let type: EKEntityType = op == "event" ? .event : .reminder
        guard access(type) == "granted" else { return ["error":"Apple access unavailable."] }
        let matches = store.calendars(for:type).filter{$0.title == list && $0.allowsContentModifications}
        guard matches.count == 1 else { return ["error":"Choose one uniquely named writable calendar or list."] }
        switch op {
        case "event":
            guard let s = parse(p["start"]), let e = parse(p["end"]), e > s else { return ["error":"Invalid event times."] }
            let item = EKEvent(eventStore:store)
            item.calendar = matches[0]; item.title = title; item.startDate = s; item.endDate = e; item.timeZone = zone
            try store.save(item,span:.thisEvent)
        case "reminder":
            let item = EKReminder(eventStore:store)
            item.calendar = matches[0]; item.title = title
            if let start = p["start"] {
                guard let due = parse(start) else { return ["error":"Invalid reminder date."] }
                let timed = p["timed"] == "yes"
                item.dueDateComponents = calendar.dateComponents(timed ? [.year,.month,.day,.hour,.minute,.timeZone]:[.year,.month,.day], from:due)
                if timed { item.addAlarm(EKAlarm(absoluteDate:due)) }
            }
            try store.save(item,commit:true)
        case "complete":
            guard let id = p["id"], let r = store.calendarItem(withIdentifier:id) as? EKReminder, !r.isCompleted, r.title == title, r.calendar.calendarIdentifier == matches[0].calendarIdentifier, revision(r) == p["revision"] else { return ["error":"Reminder changed. Ask again."] }
            r.isCompleted = true
            try store.save(r,commit:true)
        default: return ["error":"Unknown command."]
        }
        return ["saved":true]
    }
    @MainActor static func main() async {
        _ = NSApplication.shared
        guard CommandLine.arguments.count == 2, let id = UUID(uuidString:CommandLine.arguments[1]) else { return }
        let root = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".local/share/mexicuts-voice/apple/"+id.uuidString.lowercased())
        let input = root.appendingPathComponent("request.json")
        guard let data = try? Data(contentsOf:input), let p = try? JSONDecoder().decode([String:String].self,from:data), (try? FileManager.default.removeItem(at:input)) != nil else { return }
        let result = (try? await perform(p)) ?? ["error":"Apple could not verify this request. Check the app before retrying."]
        try? JSONSerialization.data(withJSONObject:result).write(to:root.appendingPathComponent("result.json"),options:.atomic)
    }
}
