// The hand and the eyes of whoever directs the film (stage.ts): it moves the pointer as a hand does, types as fingers do, and finds where
// something stands on the screen. One order in a line, as JSON, and one line back when it is done.
//
// Only for film.sh on a Mac that nobody sits at: whatever it does, it does to whoever is there.
import AppKit
import ApplicationServices

setvbuf(stdout, nil, _IOLBF, 0)
guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] != nil else { fatalError("Only on a Mac that nobody uses.") }

typealias Order = [String: Any]

func tell(_ what: [String: Any]) {
    let data = try! JSONSerialization.data(withJSONObject: what, options: [.sortedKeys, .withoutEscapingSlashes])
    print(String(decoding: data, as: UTF8.self))
}

// The pointer and the keys

let source = CGEventSource(stateID: .hidSystemState)
var pointer = CGEvent(source: nil)?.location ?? .zero
var isDown = false

func post(_ kind: CGEventType) {
    let event = CGEvent(mouseEventSource: source, mouseType: kind, mouseCursorPosition: pointer, mouseButton: .left)
    if kind == .leftMouseDown || kind == .leftMouseUp { event?.setIntegerValueField(.mouseEventClickState, value: 1) }
    event?.post(tap: .cghidEventTap)
}

/// 120 times a second something of `seconds`, by the clock and not by the pauses: `share` goes from nought to one.
func during(_ seconds: Double, _ step: (Double) -> Void) {
    let began = CACurrentMediaTime()
    var n = 1.0
    while true {
        let share = min(1, n / 120 / max(seconds, 0.001))
        let left = began + n / 120 - CACurrentMediaTime()
        if left > 0 { Thread.sleep(forTimeInterval: left) }
        step(share)
        if share >= 1 { return }
        n = max(n + 1, ((CACurrentMediaTime() - began) * 120).rounded(.up))
    }
}

/// A hand starts softly, is fastest in the middle and comes to rest softly: the path with the least jerk.
func hand(_ t: Double) -> Double { t * t * t * (10 - 15 * t + 6 * t * t) }

/// Never quite straight: `bow` is how far aside it goes, in shares of the way. A hand turns in the wrist and in the elbow.
func move(to end: CGPoint, for seconds: Double, bow: Double) {
    let begin = pointer, way = CGPoint(x: end.x - begin.x, y: end.y - begin.y)
    during(seconds) { share in
        let along = hand(share), aside = bow * sin(.pi * along)
        pointer = CGPoint(x: begin.x + way.x * along - way.y * aside, y: begin.y + way.y * along + way.x * aside)
        post(isDown ? .leftMouseDragged : .mouseMoved)
    }
}

func key(_ code: CGKeyCode, _ letters: String? = nil) {
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
        if let letters {
            let units = Array(letters.utf16)
            event?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
        }
        event?.post(tap: .cghidEventTap)
    }
}

/// Not even: a pause before a new word, and pairs that fingers know go faster. The same every time, so one film is like the next.
func type(_ text: String, for seconds: Double) {
    let letters = Array(text)
    var weights: [Double] = []
    var dice: UInt64 = 7
    for (n, letter) in letters.enumerated() {
        dice = dice &* 6364136223846793005 &+ 1442695040888963407
        let luck = 0.65 + 0.7 * Double(dice >> 40) / Double(1 << 24)
        weights.append(luck * (n > 0 && letters[n - 1] == " " ? 1.5 : letter == " " ? 0.8 : 1))
    }
    let all = weights.reduce(0, +), began = CACurrentMediaTime()
    var sum = 0.0
    for (letter, weight) in zip(letters, weights) {
        sum += weight
        let left = began + seconds * sum / all - CACurrentMediaTime()
        if left > 0 { Thread.sleep(forTimeInterval: left) }
        key(0, String(letter))
    }
}

func scroll(by points: Double, for seconds: Double) {
    var done = 0.0
    during(seconds) { share in
        let now = (points * hand(share)).rounded()
        if now != done {
            CGEvent(scrollWheelEvent2Source: source, units: .pixel, wheelCount: 1, wheel1: Int32(done - now), wheel2: 0, wheel3: 0)?
                .post(tap: .cghidEventTap)
        }
        done = now
    }
}

// What stands on the screen

/// What macOS tells a program about the others comes in only while it listens.
func listen() { RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.02)) }

func app(_ name: String) -> NSRunningApplication? {
    listen()
    return NSWorkspace.shared.runningApplications.first { $0.bundleURL?.lastPathComponent == "\(name).app" || $0.localizedName == name }
}

func read(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func frame(_ element: AXUIElement) -> CGRect? {
    guard let place = read(element, kAXPositionAttribute), let size = read(element, kAXSizeAttribute) else { return nil }
    var (origin, extent) = (CGPoint.zero, CGSize.zero)
    AXValueGetValue(place as! AXValue, .cgPoint, &origin)
    AXValueGetValue(size as! AXValue, .cgSize, &extent)
    return CGRect(origin: origin, size: extent)
}

func names(_ element: AXUIElement) -> [String] {
    [kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute, kAXValueAttribute, kAXIdentifierAttribute].compactMap { read(element, $0) as? String }.filter { !$0.isEmpty }
}

func children(_ element: AXUIElement) -> [AXUIElement] { read(element, kAXChildrenAttribute) as? [AXUIElement] ?? [] }

/// Everything of an app, the windows first, a layer after the other. Whoever is looked for in a page lies deep.
func walk(_ name: String, most: Int = 4000, _ see: (AXUIElement, Int) -> Bool) {
    guard let pid = app(name)?.processIdentifier else { return }
    let whole = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(whole, 2)
    // A panel without a frame may stand only among the children.
    let windows = read(whole, kAXWindowsAttribute) as? [AXUIElement] ?? []
    var line = (windows + children(whole).filter { one in !windows.contains { CFEqual($0, one) } }).map { ($0, 0) }
    var at = 0
    while at < line.count, at < most {
        let (element, deep) = line[at]
        if see(element, deep) { return }
        line += children(element).map { ($0, deep + 1) }
        at += 1
    }
}

func shown(_ rect: CGRect) -> [String: Any] {
    ["x": Double(rect.origin.x), "y": Double(rect.origin.y), "width": Double(rect.width), "height": Double(rect.height)]
}

func windows() -> [[String: Any]] {
    let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    return all.compactMap { one in
        guard let bounds = one[kCGWindowBounds as String] as? NSDictionary, let rect = CGRect(dictionaryRepresentation: bounds) else { return nil }
        // By the name of its bundle: what an app is called depends on the language of the Mac.
        let owner = NSRunningApplication(processIdentifier: one[kCGWindowOwnerPID as String] as? pid_t ?? 0)?.bundleURL
        return shown(rect).merging([
            "of": owner?.deletingPathExtension().lastPathComponent ?? one[kCGWindowOwnerName as String] ?? "",
            "layer": one[kCGWindowLayer as String] ?? 0, "name": one[kCGWindowName as String] ?? "",
        ]) { a, _ in a }
    }
}

/// How often macOS tells a program that a display is drawn anew, in one second. WebKit draws by that.
func ticks(_ display: CGDirectDisplayID) -> [String: Any] {
    final class Count: @unchecked Sendable {
        private let lock = NSLock()
        private var n = 0
        func one() { lock.withLock { n += 1 } }
        var all: Int { lock.withLock { n } }
    }
    let count = Count()
    var link: CVDisplayLink?
    let made = CVDisplayLinkCreateWithCGDisplay(display, &link)
    guard let link else { return ["display": Int(display), "made": Int(made)] }
    CVDisplayLinkSetOutputHandler(link) { _, _, _, _, _ in count.one(); return kCVReturnSuccess }
    let began = CVDisplayLinkStart(link)
    Thread.sleep(forTimeInterval: 1)
    CVDisplayLinkStop(link)
    return ["display": Int(display), "made": Int(made), "began": Int(began), "ticks": count.all]
}

/// Of how many colours a part of a picture is. A page that nobody has drawn has one or two.
func colours(_ file: String, _ rect: CGRect, scale: Double) -> Int? {
    guard let data = try? Data(contentsOf: URL(fileURLWithPath: file)), let image = NSBitmapImageRep(data: data) else { return nil }
    var seen = Set<Int>()
    for n in 0..<160 {
        for k in 0..<100 {
            let x = Int((rect.minX + rect.width * (Double(n) + 0.5) / 160) * scale), y = Int((rect.minY + rect.height * (Double(k) + 0.5) / 100) * scale)
            guard x < image.pixelsWide, y < image.pixelsHigh, let one = image.colorAt(x: x, y: y) else { continue }
            seen.insert(Int(one.redComponent * 31) << 10 | Int(one.greenComponent * 31) << 5 | Int(one.blueComponent * 31))
        }
    }
    return seen.count
}

// One order after another

func does(_ order: Order) -> [String: Any] {
    let number = { (name: String, usual: Double) in (order[name] as? NSNumber)?.doubleValue ?? usual }
    let text = { (name: String) in order[name] as? String ?? "" }
    let seconds = number("for", 0)
    switch text("do") {
    case "move":
        move(to: CGPoint(x: number("x", pointer.x), y: number("y", pointer.y)), for: seconds, bow: number("bow", 0.05))
    case "press":
        post(.leftMouseDown)
        Thread.sleep(forTimeInterval: 0.09)
        post(.leftMouseUp)
    case "down":
        post(.leftMouseDown)
        isDown = true
    case "up":
        isDown = false
        post(.leftMouseUp)
    case "type":
        type(text("text"), for: seconds)
    case "key":
        key(CGKeyCode(number("code", 0)))
    case "scroll":
        scroll(by: number("by", 0), for: seconds)
    case "wait":
        Thread.sleep(forTimeInterval: seconds)
    case "find":
        // Exactly these words before others that begin with them.
        var near: CGRect?
        var found: CGRect?
        walk(text("app")) { element, _ in
            let called = names(element)
            guard called.contains(where: { $0.hasPrefix(text("text")) }), let rect = frame(element), rect.width > 0 else { return false }
            if let role = order["role"] as? String, read(element, kAXRoleAttribute) as? String != role { return false }
            if called.contains(text("text")) { found = rect } else { near = near ?? rect }
            return found != nil
        }
        return (found ?? near).map(shown) ?? ["none": true]
    case "tree":
        var lines: [String] = []
        walk(text("app"), most: Int(number("most", 600))) { element, deep in
            let role = read(element, kAXRoleAttribute) as? String ?? "?", rect = frame(element) ?? .null
            lines.append("\(deep) \(role) \(names(element).map { String($0.prefix(60)) }) \(rect.isNull ? "" : "\(Int(rect.minX)),\(Int(rect.minY)) \(Int(rect.width))x\(Int(rect.height))")")
            return false
        }
        return ["lines": lines]
    case "windows":
        return ["windows": windows()]
    case "place":
        guard let pid = app(text("app"))?.processIdentifier, let window = (read(AXUIElementCreateApplication(pid), kAXWindowsAttribute) as? [AXUIElement])?.first else { return ["none": true] }
        var (origin, size) = (CGPoint(x: number("x", 0), y: number("y", 0)), CGSize(width: number("width", 0), height: number("height", 0)))
        // Twice: a window that is too large for its new place is made smaller first by macOS.
        for _ in 0..<2 {
            AXUIElementSetAttributeValue(window, kAXPositionAttribute as CFString, AXValueCreate(.cgPoint, &origin)!)
            AXUIElementSetAttributeValue(window, kAXSizeAttribute as CFString, AXValueCreate(.cgSize, &size)!)
        }
        return frame(window).map(shown) ?? ["none": true]
    case "close":
        guard let pid = app(text("app"))?.processIdentifier else { return ["none": true] }
        var closed = 0
        for window in read(AXUIElementCreateApplication(pid), kAXWindowsAttribute) as? [AXUIElement] ?? [] {
            guard let cross = read(window, kAXCloseButtonAttribute) else { continue }
            AXUIElementPerformAction(cross as! AXUIElement, kAXPressAction as CFString)
            closed += 1
        }
        return ["closed": closed]
    case "fill":
        guard let pid = app(text("app"))?.processIdentifier else { return ["none": true] }
        // The green button. A panel without a frame has none.
        let all = read(AXUIElementCreateApplication(pid), kAXWindowsAttribute) as? [AXUIElement] ?? []
        guard let button = all.compactMap({ read($0, "AXFullScreenButton") }).first else { return ["none": true] }
        return ["done": AXUIElementPerformAction(button as! AXUIElement, kAXPressAction as CFString) == .success]
    case "front":
        return ["done": app(text("app"))?.activate(options: [.activateAllWindows]) ?? false]
    case "wallpaper":
        let file = URL(fileURLWithPath: text("file"))
        for screen in NSScreen.screens { try? NSWorkspace.shared.setDesktopImageURL(file, for: screen, options: [:]) }
    case "displays":
        listen()
        return ["displays": NSScreen.screens.map { screen in
            shown(screen.frame).merging(["scale": Double(screen.backingScaleFactor), "name": screen.localizedName, "free": shown(screen.visibleFrame), "rate": screen.maximumFramesPerSecond]) { a, _ in a }
        }]
    case "ticks":
        listen()
        return ["ticks": NSScreen.screens.compactMap { ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value }.map(ticks)]
    case "colours":
        let rect = CGRect(x: number("x", 0), y: number("y", 0), width: number("width", 0), height: number("height", 0))
        return colours(text("file"), rect, scale: number("scale", 2)).map { ["count": $0] } ?? ["none": true]
    case "may":
        return ["reads": AXIsProcessTrusted(), "sees": CGPreflightScreenCaptureAccess(), "calm": NSWorkspace.shared.accessibilityDisplayShouldReduceMotion, "solid": NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency]
    default:
        return ["problem": "nobody taught me to \(text("do"))"]
    }
    return ["done": true, "x": Double(pointer.x), "y": Double(pointer.y)]
}

while let line = readLine() {
    guard let order = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? Order else { continue }
    tell(does(order))
}
