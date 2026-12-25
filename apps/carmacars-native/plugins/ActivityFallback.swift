import SwiftUI
import WidgetKit
import ActivityKit

// REQ-1123 (Abbas, Dec 24: "There's still that black weird notification thing"): what a Live Activity shows when its widget
// code is not there to draw it (the app was updated and not opened yet, or the phone did not hand the code over). The words
// come with the activity itself, so the box is never empty. Added to expo-widgets by plugins/with-carmacars.js.
struct ActivityFallback: View {
  private let title: String
  private let line: String
  private let until: Date?

  init(props: String?) {
    let p = props.flatMap { $0.data(using: .utf8) }.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
    func word(_ keys: [String]) -> String { keys.lazy.compactMap { p[$0] as? String }.first { !$0.isEmpty } ?? "" }
    let t = word(["title", "car"])
    title = t.isEmpty ? "CarmaCars" : t
    let l = word(["detail", "label"])
    line = l.isEmpty ? "Open the app to see more" : l
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let u = word(["until"])
    let d = f.date(from: u) ?? ISO8601DateFormatter().date(from: u)
    until = d.flatMap { $0 > Date() ? $0 : nil }
  }

  var body: some View {
    HStack(spacing: 12) {
      Image(systemName: "car.fill").foregroundStyle(Color(red: 0.89, green: 0.02, blue: 0.07))
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.system(size: 17, weight: .bold)).foregroundStyle(.white).lineLimit(1)
        Text(line).font(.system(size: 13)).foregroundStyle(.white.opacity(0.7)).lineLimit(1)
      }
      Spacer(minLength: 4)
      if let until {
        Text(timerInterval: Date()...until).font(.system(size: 22, weight: .bold)).monospacedDigit().foregroundStyle(.white)
          .multilineTextAlignment(.trailing).frame(width: 104, alignment: .trailing)
      }
    }
    .padding(16)
    .activityBackgroundTint(Color(red: 0.04, green: 0.04, blue: 0.04))
  }
}

struct ActivitySectionFallback: View {
  let sectionName: String
  let props: String?

  var body: some View {
    switch sectionName {
    case "compactLeading", "minimal": Image(systemName: "car.fill").foregroundStyle(Color(red: 0.89, green: 0.02, blue: 0.07))
    case "expandedBottom": ActivityFallback(props: props)
    default: EmptyView()
    }
  }
}
