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
      .filter { l in ["CARMA", "To do", "need", "Check-in", "Sign in"].contains { l.localizedCaseInsensitiveContains($0) } }.joined(separator: " | ")
  }

  func test1HomeScreen() {
    allow()
    XCUIDevice.shared.press(.home); wait(3); allow()
    shot("1-home-island")
    at(0.5, 0.72).press(forDuration: 2.5); wait(1)
    if !tap(home.buttons["Edit"], 4) { shot("2-edit", tree: true) }
    if !tap(home.buttons["Add Widget"], 4) { shot("2-menu", tree: true) }
    let search = home.searchFields.firstMatch
    if tap(search) { search.typeText("CarmaCars"); wait(3) }
    shot("2-search", tree: true)
    let row = home.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'CarmaCars' AND (elementType == 75 OR elementType == 9)")).firstMatch
    tap(row); wait(3)
    shot("3-gallery-small", tree: true)
    home.swipeLeft(); wait(3)
    shot("3-gallery-medium")
    tap(home.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch); wait(4)
    XCUIDevice.shared.press(.home); wait(5)
    shot("4-home-widget", tree: true)
    let w = words(); print("SEEN home: \(w)")
    XCTAssertFalse(w.localizedCaseInsensitiveContains("Sign in"), "the widget says Sign in to a signed-in person")
    XCTAssertTrue(w.localizedCaseInsensitiveContains("need"), "the widget has no figure")
  }

  func test2LockScreen() {
    lockButton(); lockButton(); wait(2); allow(); wait(2)
    shot("5-lock", tree: true)
    let w = words(); print("SEEN lock: \(w)")
    XCTAssertTrue(w.localizedCaseInsensitiveContains("Check-in"), "the Live Activity shows nothing")
  }

  func test3LockScreenWidget() {
    lockButton(); lockButton(); wait(2)
    at(0.5, 0.45).press(forDuration: 2.5); wait(2)
    shot("6-customize", tree: true)
    tap(home.buttons["Customize"], 4); wait(2)
    shot("6-lock-or-home", tree: true)
  }
}
