import AppIntents

// REQ-084: the CarmaCars button for Control Center, the Lock Screen's bottom corners and the Action button (iOS 18). It says what
// the widget says first ("3 need you", "2 to check in") and opens that person's own page. with-carmacars.js adds this file to the
// widget extension's index.swift. The link is a universal link: Apple's OpenURLIntent opens nothing else.
@available(iOS 18.0, *)
struct CarmaCarsNow { let text: String; let path: String }

@available(iOS 18.0, *)
struct CarmaCarsNowProvider: ControlValueProvider {
  var previewValue: CarmaCarsNow { CarmaCarsNow(text: "Open", path: "/") }

  func currentValue() async throws -> CarmaCarsNow {
    // the board the app last handed the widget (src/widgets/props.ts glanceProps)
    guard let entry = WidgetsStorage.getArray(forKey: "__expo_widgets_Glance_timeline")?.first as? [String: Any],
          let props = entry["props"] as? [String: Any],
          let json = (props["board"] as? String)?.data(using: .utf8),
          let board = try? JSONSerialization.jsonObject(with: json) as? [String: Any],
          let lead = board["lead"] as? [String: Any],
          let value = lead["value"] as? String, let label = lead["label"] as? String else { return previewValue }
    let path = (lead["path"] as? String) ?? (board["path"] as? String) ?? "/"
    // a control can stand on a locked phone: never an amount there
    return CarmaCarsNow(text: value.contains("$") ? "Your earnings" : "\(value) \(label)", path: path.hasPrefix("/") ? path : "/")
  }
}

@available(iOS 18.0, *)
struct OpenCarmaCars: AppIntent {
  static let title: LocalizedStringResource = "Open CarmaCars"
  static let isDiscoverable = false
  @Parameter(title: "Page") var path: String

  init() { path = "/" }
  init(path: String) { self.path = path }

  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(URL(string: "https://carmacars.ca\(path)") ?? URL(string: "https://carmacars.ca/")!))
  }
}

@available(iOS 18.0, *)
struct CarmaCarsControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "CarmaCarsControl", provider: CarmaCarsNowProvider()) { now in
      ControlWidgetButton(action: OpenCarmaCars(path: now.path)) {
        Label { Text("CarmaCars"); Text(now.text) } icon: { Image(systemName: "car.fill") }
      }
      .tint(.red)
    }
    .displayName("CarmaCars")
    .description("Opens what needs you now.")
  }
}
