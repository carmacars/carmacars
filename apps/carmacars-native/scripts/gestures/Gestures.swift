import XCTest

// REQ-1323: a finger for scripts/sim-devices.mjs on an iPhone and an iPad (the iPhone Duo has duoctl): asks the script for the
// next step, does it on the running app, and says how it went. It never starts or stops the app.
@MainActor final class Gestures: XCTestCase {
  // APP: another app to touch (sim-safari.mjs: Safari)
  private let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP"] ?? "ca.carmacars.app")
  private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private let url = URL(string: ProcessInfo.processInfo.environment["STEPS"] ?? "http://localhost:4603")!

  /// XCTest waits for an app to stand still before each touch; a loading picture never does
  private func neverWait() {
    guard let c = NSClassFromString("XCUIApplicationProcess") else { return }
    let one = NSSelectorFromString("waitForQuiescenceIncludingAnimationsIdle:"), two = NSSelectorFromString("waitForQuiescenceIncludingAnimationsIdle:isPreEvent:")
    if let m = class_getInstanceMethod(c, one) { let b: @convention(block) (AnyObject, Bool) -> Void = { _, _ in }; method_setImplementation(m, imp_implementationWithBlock(b)) }
    if let m = class_getInstanceMethod(c, two) { let b: @convention(block) (AnyObject, Bool, Bool) -> Void = { _, _, _ in }; method_setImplementation(m, imp_implementationWithBlock(b)) }
  }
  private func ask(_ said: [String: Any]) -> [String: Any]? {
    var r = URLRequest(url: url); r.httpMethod = "POST"; r.timeoutInterval = 600; r.httpBody = try? JSONSerialization.data(withJSONObject: said)
    var out: [String: Any]?; let done = DispatchSemaphore(value: 0)
    URLSession.shared.dataTask(with: r) { d, _, _ in out = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }; done.signal() }.resume()
    done.wait(); return out
  }
  private func at(_ x: Double, _ y: Double) -> XCUICoordinate { app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)) }
  private func find(_ c: [String: Any]) -> XCUIElement? {
    let key = c["id"] as? String, label = c["label"] as? String
    let q = app.descendants(matching: .any).matching(NSPredicate(format: key != nil ? "identifier == %@" : "label == %@", key ?? label ?? ""))
    guard q.firstMatch.waitForExistence(timeout: 4) else { return nil }
    return q.allElementsBoundByIndex.last { $0.exists && !$0.frame.isEmpty && app.frame.contains(CGPoint(x: $0.frame.midX, y: $0.frame.midY)) }
  }

  private let no = ["Don\u{2019}t Allow", "Don't Allow", "Not now", "Not Now", "Cancel", "Close", "OK"]
  private func asked() -> XCUIElement? { [home, app].map { $0.alerts.firstMatch }.first { $0.exists } }
  /// a window of iOS itself over the app (share sheet, web page, photos, files): its page cannot be reached until that is closed. One search, each costs a slow Mac a second
  private func foreign() -> Bool {
    app.descendants(matching: .any).matching(NSPredicate(format: "identifier IN {'ActivityListView', 'OpenInSafariButton', 'photos_layout', 'FullDocumentManagerViewControllerNavigationBar'} OR label == 'Open in Safari'")).firstMatch.exists
  }
  private func putAway(all: Bool) -> Bool {
    // iOS lists a button of its own question twice, one inside the other: the first is taken, and touched by its place
    if let a = asked() { let b = no.map { a.buttons[$0].firstMatch }.first { $0.exists } ?? a.buttons.firstMatch; if b.exists { let f = b.frame; at(f.midX, f.midY).tap() }; return true }
    let over = foreign(); guard all || over else { return false }
    let shut = app.buttons.matching(NSPredicate(format: over ? "label IN {'Close', 'Cancel', 'Done'}" : "label IN {'Close', 'Cancel'}")).allElementsBoundByIndex.last { $0.exists && !$0.frame.isEmpty && $0.frame.midY > 50 && $0.frame.midY < app.frame.height * 0.75 }
    if let f = shut?.frame { at(f.midX, f.midY).tap(); return true }
    guard over else { return false }
    at(app.frame.midX, 70).tap(); return true // beside a half sheet
  }

  func testSteps() {
    continueAfterFailure = true; neverWait()
    var said: [String: Any] = ["ready": true]
    while let c = ask(said), let step = c["do"] as? String, step != "end" {
      said = ["ok": true]; let n = { (k: String) in (c[k] as? NSNumber)?.doubleValue ?? 0 }
      switch step {
      case "size": said["w"] = app.frame.width; said["h"] = app.frame.height
      case "allow": for l in ["Allow", "Allow While Using App", "OK", "Not Now"] where home.buttons[l].exists { home.buttons[l].tap(); said["pressed"] = l }
      case "home": XCUIDevice.shared.press(.home)
      case "banner": // an alert as the phone shows it, by its words, over the app or the Home Screen (sim-taps.mjs)
        let e = home.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", c["has"] as? String ?? "")).firstMatch
        said["ok"] = e.waitForExistence(timeout: 30)
        if said["ok"] as? Bool == true {
          try? XCUIScreen.main.screenshot().image.jpegData(compressionQuality: 0.6)?.write(to: URL(fileURLWithPath: c["file"] as? String ?? "/tmp/x.jpg"))
          // a stalled Mac sends the touch after the alert has left the screen: said, so the caller can show it again
          let t = Date(); e.tap(); said["late"] = Date().timeIntervalSince(t) > 4
        }
      case "clear": // puts away what iOS or the app left on top: a question, the share sheet, a web page, a picker. all = also the app's own open window
        said["ok"] = false
        for i in 0..<5 { guard putAway(all: i == 0 && (c["all"] as? Bool ?? false)) else { said["ok"] = true; break }; said["did"] = true; Thread.sleep(forTimeInterval: 0.8) }
      case "tap": at(n("x"), n("y")).tap()
      case "type": app.typeText(c["text"] as? String ?? "") // into the field that has the keyboard
      case "press": if let e = find(c) { said["x"] = e.frame.midX; said["y"] = e.frame.midY; said["at"] = Int(Date().timeIntervalSince1970 * 1000); at(e.frame.midX, e.frame.midY).tap() } else { said["ok"] = false }
      case "seen": said["ok"] = find(c) != nil
      case "place": // where a control is, also above or below what the screen shows now
        let q = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@ OR identifier == %@", c["label"] as? String ?? "", c["id"] as? String ?? "-"))
        let f = q.firstMatch.waitForExistence(timeout: 2) ? q.allElementsBoundByIndex.map(\.frame).last { !$0.isEmpty && $0.midX > 0 && $0.midX < app.frame.width } : nil
        said["ok"] = f != nil; said["x"] = f?.midX ?? 0; said["y"] = f?.midY ?? 0
      case "photos": // the iPhone's own photo picker, open over the app: some photos, then its Add button
        let q = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo' OR label BEGINSWITH 'Screenshot'")); let want = Int(n("n"))
        said["there"] = q.firstMatch.waitForExistence(timeout: 20) ? q.count : 0
        for i in 0..<min(want, q.count) { let f = q.element(boundBy: i).frame; if !f.midX.isFinite || f.isEmpty { continue }; at(f.midX, f.midY).tap(); Thread.sleep(forTimeInterval: 0.6) }
        if let to = c["file"] as? String { try? XCUIScreen.main.screenshot().image.jpegData(compressionQuality: 0.6)?.write(to: URL(fileURLWithPath: to)) }
        let add = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Add' OR label == 'Done'")).firstMatch
        said["ok"] = q.count >= want && add.waitForExistence(timeout: 4); if add.exists { add.tap() }
        if said["ok"] as? Bool == false { said["tree"] = String(app.debugDescription.prefix(6000)) }
      case "swipe": at(n("x1"), n("y1")).press(forDuration: 0.05, thenDragTo: at(n("x2"), n("y2")), withVelocity: XCUIGestureVelocity(rawValue: 700), thenHoldForDuration: 0.05)
      case "control": // a web page's control by the words it is read with (not plain text), brought to the middle and tapped
        let q = app.webViews.descendants(matching: .any).matching(NSPredicate(format: "(label CONTAINS %@ OR value CONTAINS %@) AND elementType != %d", c["has"] as? String ?? "", c["has"] as? String ?? "", XCUIElement.ElementType.staticText.rawValue))
        said["ok"] = false
        guard q.firstMatch.waitForExistence(timeout: 15) else { break }
        for _ in 0..<14 {
          let f = q.firstMatch.frame, h = app.frame.height
          if f.midY > h * 0.15 && f.midY < h * 0.75 { break }
          let by = max(-h * 0.35, min(h * 0.35, f.midY - h * 0.45))
          at(app.frame.width * 0.04, h * 0.5 + by / 2).press(forDuration: 0.05, thenDragTo: at(app.frame.width * 0.04, h * 0.5 - by / 2), withVelocity: .slow, thenHoldForDuration: 0.3)
        }
        let e = q.firstMatch, f = e.frame
        said["type"] = e.elementType.rawValue; said["label"] = e.label; said["x"] = f.midX; said["y"] = f.midY
        at(f.midX, f.midY).tap(); said["ok"] = true
      case "there": said["ok"] = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR placeholderValue CONTAINS %@", c["has"] as? String ?? "", c["has"] as? String ?? "")).firstMatch.waitForExistence(timeout: 6)
      case "tree": said["tree"] = String(app.debugDescription.prefix(60000))
      case "rotate": XCUIDevice.shared.orientation = c["to"] as? String == "landscape" ? .landscapeLeft : .portrait
      case "shot": said["ok"] = (try? XCUIScreen.main.screenshot().image.jpegData(compressionQuality: 0.6)?.write(to: URL(fileURLWithPath: c["file"] as? String ?? "/tmp/x.jpg"))) != nil
      default: said["ok"] = false
      }
    }
  }
}
