// REQ-1123: turns the generated iPhone project into the "nocode" test app of sim-widgets.sh. Never part of a store build.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const lib = path.join(import.meta.dirname, '../node_modules/expo-widgets/ios');
const edit = (file, from, to) => {
  const p = path.join(lib, file); const s = readFileSync(p, 'utf8');
  if (s.split(from).length !== 2) throw new Error(`${file} changed: update scripts/sim-nocode.mjs`);
  writeFileSync(p, s.replace(from, () => to));
};
// the keychain outlives an uninstall: what the app before it stored has to go too
edit('WidgetsStorage.swift', 'forKey key: String) {\n    guard PropertyList', 'forKey key: String) {\n    if key.contains("live_activity") { removeObject(forKey: key); return }\n    guard PropertyList');
edit('LiveActivityFactory.swift', '  static func clearEnded() {\n', '  static func clearEnded() {\n    if UserDefaults.standard.bool(forKey: "keepLeftover") { return }\n');
edit('LiveActivityFactory.swift', '      instances[activity.id] = instance\n      return instance\n    } catch', '      instances[activity.id] = instance\n      if UserDefaults.standard.bool(forKey: "endsAtOnce") { Task { try? await Task.sleep(nanoseconds: 3_000_000_000); await activity.end(nil, dismissalPolicy: .default) } }\n      return instance\n    } catch');
