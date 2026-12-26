import XCTest

// REQ-1123: puts the CarmaCars widget on the Home and Lock Screen the way a person does and takes a picture of each step.
// Started by scripts/sim-widgets.mjs, after the app signed in.
@MainActor final class WidgetCheck: XCTestCase {
  private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private let out = ProcessInfo.processInfo.environment["OUT"] ?? "/tmp"
  private let pass = ProcessInfo.processInfo.environment["NAME"] ?? "after"

  private func shot(_ step: String, tree: Bool = false) {
    let file = "\(out)/\(pass)-\(step)"
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: file + ".png"))
    if tree { try? home.debugDescription.write(toFile: file + ".txt", atomically: true, encoding: .utf8) }
  }
  private func wait(_ s: Double) { Thread.sleep(forTimeInterval: s) }
  @discardableResult private func tap(_ e: XCUIElement, _ s: Double = 8) -> Bool {
    guard e.waitForExistence(timeout: s) else { return false }
    e.tap(); wait(1.5); return true
  }
  private func at(_ x: Double, _ y: Double) -> XCUICoordinate { home.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)) }
  private func allow() { for l in ["Allow", "Always Allow"] where home.buttons[l].exists { home.buttons[l].tap(); wait(1) } }
  private func lockButton() { XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton")); wait(2) }
  /// everything our widgets and activities say, as VoiceOver would read it
  private func words() -> String {
    // read from one snapshot: a running clock changes the screen between two reads
    let tree = home.debugDescription as NSString
    return try! NSRegularExpression(pattern: "label: '([^\n]*?)'(,|\n)").matches(in: tree as String, range: NSRange(location: 0, length: tree.length))
      .map { tree.substring(with: $0.range(at: 1)) }
      .filter { l in ["Cars out", "Next job", "Open leads", "Return in", "Requests", "To do", "Check-in", "Check-out", "Sign in"].contains { l.localizedCaseInsensitiveContains($0) } }.joined(separator: " | ")
  }

  /// adds one size of the widget from the gallery: 0 small, 1 medium, 2 large
  private func add(_ size: Int, _ name: String) {
    XCUIDevice.shared.press(.home); wait(2)
    at(0.5, size == 2 ? 0.72 : 0.9).press(forDuration: 2.5); wait(1)
    if !tap(home.buttons["Edit"], 4) { shot("2-edit-\(name)", tree: true) }
    if !tap(home.buttons["Add Widget"], 4) { shot("2-menu-\(name)", tree: true) }
    let search = home.searchFields.firstMatch
    if tap(search) { search.typeText("CarmaCars"); wait(3) }
    let row = home.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'CarmaCars' AND (elementType == 75 OR elementType == 9)")).firstMatch
    tap(row); wait(3)
    if size == 2 { shot("3-gallery-small") }
    for i in 0..<size { home.swipeLeft(); wait(2); if size == 2 && i == 0 { shot("3-gallery-medium") } }
    tap(home.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch); wait(4)
    XCUIDevice.shared.press(.home); wait(4)
    shot("4-home-\(name)", tree: true)
  }

  func test1HomeScreen() {
    allow()
    XCUIDevice.shared.press(.home); wait(3); allow()
    shot("1-home-island")
    add(2, "large")
    let w = words(); print("SEEN home: \(w)")
    XCTAssertFalse(w.localizedCaseInsensitiveContains("Sign in"), "the widget says Sign in to a signed-in person")
    for x in ["Cars out", "Requests", "To do", "Check-in"] { XCTAssertTrue(w.localizedCaseInsensitiveContains(x), "the large widget does not show \(x)") }
    add(1, "medium")
    add(0, "small")
    choose("New requests", "Waiting for you")
  }

  /// REQ-1369: hold the small widget, Edit Widget, Show: it then draws that choice
  private func choose(_ name: String, _ says: String) {
    at(0.27, 0.17).press(forDuration: 1.6); wait(1)
    if !tap(home.buttons["Edit Widget"], 5) { shot("4-choose-menu", tree: true) }
    _ = home.buttons["Automatic"].waitForExistence(timeout: 20); shot("4-choose-sheet", tree: true)
    let auto = home.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Automatic' OR value CONTAINS 'Automatic'"))
    tap(auto.element(boundBy: max(0, auto.count - 1))); wait(2); shot("4-choose-list", tree: true)
    tap(home.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name)).firstMatch); wait(2); shot("4-choose-picked", tree: true)
    XCUIDevice.shared.press(.home); wait(3); XCUIDevice.shared.press(.home); wait(4)
    shot("4-chosen", tree: true)
    XCTAssertTrue(home.debugDescription.contains(says), "the widget does not show the choice \(name)")
  }

  /// the page with the widgets, for the person named in WHO (started once for each of them after the main run)
  func test4HomePage() throws {
    guard let who = ProcessInfo.processInfo.environment["WHO"] else { throw XCTSkip("only for a named person") }
    XCUIDevice.shared.press(.home); wait(2); XCUIDevice.shared.press(.home); wait(3)
    shot("7-\(who)", tree: true)
  }

  /// REQ-1369: the Home Screen in one tint, as a person sets it: hold it, Edit, Customize, Tinted
  func test6Tinted() throws {
    guard let who = ProcessInfo.processInfo.environment["WHO"] else { throw XCTSkip("only for a named person") }
    XCUIDevice.shared.press(.home); wait(2)
    at(0.5, 0.9).press(forDuration: 2.5); wait(1)
    tap(home.buttons["Edit"], 4); tap(home.buttons["Customize"], 4); shot("7-\(who)-sheet", tree: true)
    XCTAssertTrue(tap(home.descendants(matching: .any).matching(NSPredicate(format: "label == 'Tinted'")).firstMatch), "no Tinted to choose")
    wait(3); XCUIDevice.shared.press(.home); wait(3); XCUIDevice.shared.press(.home); wait(3)
    shot("7-\(who)", tree: true)
  }

  func test2LockScreen() {
    lockButton(); lockButton(); wait(2); allow(); wait(2)
    shot("5-lock", tree: true)
    let w = words(); print("SEEN lock: \(w)")
    XCTAssertTrue(w.localizedCaseInsensitiveContains("Check-in"), "the Live Activity shows nothing")
  }

  /// REQ-1364: one card of the Dynamic Island and the Lock Screen (WHO names it, EXPECT is a word it must say)
  func test5Card() throws {
    let env = ProcessInfo.processInfo.environment
    guard let who = env["WHO"], let expect = env["EXPECT"] else { throw XCTSkip("only for a named card") }
    XCUIDevice.shared.press(.home); wait(3); shot("8-\(who)-island")
    lockButton(); lockButton(); wait(3); allow(); wait(1)
    shot("8-\(who)-lock", tree: true)
    let said = home.debugDescription.localizedCaseInsensitiveContains(expect)
    print("SEEN card \(who): \(said ? expect : "nothing")")
    XCTAssertTrue(said, "the \(who) card does not say \(expect)")
    XCUIDevice.shared.press(.home); wait(1)
  }

  /// a Live Activity that iOS ended and left on the Lock Screen: there (WANT box) or taken away (WANT none)
  func test5Leftover() throws {
    let env = ProcessInfo.processInfo.environment
    guard let step = env["STEP"], let want = env["WANT"], !want.isEmpty else { throw XCTSkip("only for a named step") }
    lockButton(); lockButton(); wait(3)
    shot(step, tree: true)
    let w = words(); print("SEEN \(step): \(w)")
    XCTAssertEqual(w.localizedCaseInsensitiveContains("Check-in"), want == "box", "the Lock Screen should show \(want)")
  }

  func test3LockScreenWidget() {
    lockButton(); lockButton(); wait(2)
    at(0.5, 0.45).press(forDuration: 2.5); wait(2)
    shot("6-customize", tree: true)
    tap(home.buttons["Customize"], 4); wait(2)
    shot("6-lock-or-home", tree: true)
  }
}
