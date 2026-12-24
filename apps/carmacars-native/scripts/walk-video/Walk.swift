import XCTest
import ObjectiveC

// The finger of the walkthrough videos: on each screen sim-tour.mjs opens (with --video), it presses the buttons, closes
// what they open, and scrolls to the end. It asks the script what to do and says back what it pressed and where, so the
// presses can be drawn into the video. Links are not pressed: the script opens every linked page itself.
@MainActor final class Walk: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "ca.carmacars.app")
  private let script = ProcessInfo.processInfo.environment["SCRIPT"] ?? "http://localhost:4603"
  private struct Control { let label: String; let frame: CGRect }
  private struct Screen { var controls: [Control] = []; var words: Set<String> = []; var size = CGRect.zero; var end: CGFloat = 0 }
  private static let never = try! NSRegularExpression(pattern: "\\b(sign out|log out|delete|remove|cancel booking|back to admin|call|text|email|directions|share|print|download|open pdf|lock)\\b", options: .caseInsensitive)
  private static let close = ["Close", "Cancel", "Done", "Dismiss", "Not now", "Back", "Go back", "Hide"]
  private var log: [[String: Any]] = []

  // Xcode waits for a still screen before each press; the app has pictures that always move, so it would wait a minute each time
  override class func setUp() {
    super.setUp()
    guard let c = NSClassFromString("XCUIApplicationProcess") else { return }
    for name in ["waitForQuiescenceIncludingAnimationsIdle:", "waitForQuiescenceIncludingAnimationsIdle:isPreEvent:"] {
      guard let m = class_getInstanceMethod(c, NSSelectorFromString(name)) else { continue }
      if name.hasSuffix("isPreEvent:") {
        let f: @convention(block) (AnyObject, Bool, Bool) -> Void = { _, _, _ in }; method_setImplementation(m, imp_implementationWithBlock(f))
      } else {
        let f: @convention(block) (AnyObject, Bool) -> Void = { _, _ in }; method_setImplementation(m, imp_implementationWithBlock(f))
      }
    }
  }

  private func wait(_ s: Double) { Thread.sleep(forTimeInterval: s) }
  private func now() -> Int { Int(Date().timeIntervalSince1970 * 1000) }
  private func ask(_ body: [String: Any]) -> [String: Any]? {
    var r = URLRequest(url: URL(string: script)!, timeoutInterval: 600); r.httpMethod = "POST"
    r.httpBody = try? JSONSerialization.data(withJSONObject: body)
    var out: [String: Any]?; let done = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: r) { d, _, _ in out = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }; done.signal() }.resume()
    done.wait(); return out
  }
  private func look() -> Screen {
    var s = Screen(); guard let root = try? app.snapshot() else { return s }
    s.size = root.frame
    func go(_ e: XCUIElementSnapshot) {
      let l = e.label.trimmingCharacters(in: .whitespacesAndNewlines)
      if !l.isEmpty { s.words.insert(String(l.prefix(80))) }
      if e.frame.width > 0, e.frame.maxY < 20000 { s.end = max(s.end, e.frame.maxY) }
      if [.button, .switch, .tab, .checkBox, .radioButton].contains(e.elementType), e.isEnabled, !l.isEmpty { s.controls.append(Control(label: String(l.prefix(80)), frame: e.frame)) }
      e.children.forEach(go)
    }
    go(root); return s
  }
  private func press(_ c: Control, _ kind: String) {
    let p = CGVector(dx: c.frame.midX, dy: c.frame.midY)
    log.append(["at": now(), "x": p.dx, "y": p.dy, "label": c.label, "kind": kind])
    app.coordinate(withNormalizedOffset: .zero).withOffset(p).tap()
  }
  private func inside(_ f: CGRect, _ s: Screen) -> Bool { f.midX > 4 && f.midX < s.size.width - 4 && f.midY > 110 && f.midY < s.size.height - 100 && f.height > 8 }
  private func same(_ a: Screen, _ b: Screen) -> Bool { a.words.isEmpty || Double(a.words.intersection(b.words).count) > 0.5 * Double(a.words.count) }
  /// back from what a press opened; false when it would not close
  private func goBack(_ was: Screen) -> Bool {
    for _ in 0..<3 {
      let s = look(); if same(was, s), s.words.subtracting(was.words).count < 6 { return true }
      if let c = s.controls.first(where: { c in Self.close.contains { c.label.caseInsensitiveCompare($0) == .orderedSame } && !was.controls.contains { $0.label == c.label && $0.frame == c.frame } }) { press(c, "close") }
      else {
        let a = app.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.5)); a.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
      }
      wait(1)
    }
    return same(was, look())
  }
  private func walk(seconds: Double, presses: Int) -> [String: Any] {
    log = []; let until = Date().addingTimeInterval(seconds); var done = Set<String>(); var closed = true; var left = presses; var bottom = false
    var last = Set<String>()
    while Date() < until {
      let s = look(); if s.words.isEmpty { break }
      for c in s.controls where left > 0 && Date() < until && inside(c.frame, s) && !done.contains(c.label) {
        done.insert(c.label)
        if Self.never.firstMatch(in: c.label, range: NSRange(c.label.startIndex..., in: c.label)) != nil { continue }
        let before = look(); guard before.controls.contains(where: { $0.label == c.label && abs($0.frame.midY - c.frame.midY) < 4 }) else { continue }
        press(c, "press"); left -= 1; wait(1.2)
        if app.state != .runningForeground {
          let gone = app.state == .notRunning
          log.append(["at": now(), "label": c.label, "kind": gone ? "app closed" : "left the app"])
          if gone { return ["log": log, "closed": false] }
          app.activate(); wait(1); continue
        }
        let after = look()
        if after.words == before.words, after.controls.map(\.frame) == before.controls.map(\.frame) { log.append(["at": now(), "label": c.label, "kind": "nothing changed"]) }
        if !goBack(before) { closed = false; log.append(["at": now(), "label": c.label, "kind": "would not close"]); return ["log": log, "closed": closed] }
      }
      let here = look().words
      if here == last { bottom = true; break }
      last = here
      let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.03, dy: 0.78))
      log.append(["at": now(), "kind": "scroll"])
      from.press(forDuration: 0.02, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.03, dy: 0.25)), withVelocity: 900, thenHoldForDuration: 0.05)
      wait(0.7)
    }
    return ["log": log, "closed": closed, "bottom": bottom]
  }

  func testWalk() {
    executionTimeAllowance = 6 * 3600
    var said: [String: Any] = ["ready": true]
    while let what = ask(said), what["done"] == nil {
      said = walk(seconds: what["seconds"] as? Double ?? 35, presses: what["presses"] as? Int ?? 5)
    }
  }
}
