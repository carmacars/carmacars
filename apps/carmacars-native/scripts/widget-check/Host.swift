import SwiftUI

// An Xcode UI test needs an app of its own to start from; the test works on the Home and Lock Screen.
@main
struct Host: App {
  var body: some Scene { WindowGroup { Text("Widget check") } }
}
