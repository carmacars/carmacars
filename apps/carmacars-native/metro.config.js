// The bundler also reads the website's own source (the mobile API's contract and the pure rule files re-exported by src/shared.ts or
// imported by the portal counterparts), so the app and the site share one copy of each. Those files import nothing from
// packages; anything they might need is looked up in this app's node_modules, never in web/.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// REQ-844: the whole of web/src, so each slice shares the site's pure rule files without editing a list (a shared file
// still imports nothing from packages or '@/': scripts/check-app.mjs checks every one).
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../../web/src'), path.resolve(__dirname, '../../web/public/brand')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;

// The web preview (npx expo export --platform web, used for the side-by-side checks with the site at 375 px): packages that
// exist only on a phone resolve to an empty module there. The phone builds never take this path.
const WEB_EMPTY = /^(react-native-pdf|react-native-blob-util|@twilio\/voice-react-native-sdk|@livekit\/react-native|@livekit\/react-native-webrtc|react-native-webrtc|@maplibre\/maplibre-react-native|airwallex-payment-react-native|@react-native-firebase\/.*|@azzapp\/react-native-skia-video)(\/.*)?$/;
const resolveDefault = config.resolver.resolveRequest;
// REQ-1323: every Text and field of the app's own code grows with the phone's text size up to a limit (src/rn.js)
// (Metro remembers an answer by the folder that asks, not by the file: touch/ has a folder of its own, for beside another
// file its React Native was this very one again and the app stopped at its first button)
const OWN = new RegExp(`^${path.resolve(__dirname).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(app|src)/(?!rn\\.js|ui/keyboard-scroll\\.js|touch/)`);
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (name === 'react-native' && OWN.test(ctx.originModulePath)) return { type: 'sourceFile', filePath: path.resolve(__dirname, 'src/rn.js') };
  // REQ-1323: IOS_BAR=1 draws the iPhone's own bar code in the web preview (no look, but a fault in it shows)
  if (platform === 'web' && process.env.IOS_BAR && /(^|\/)ui\/system-bar$/.test(name)) return { type: 'sourceFile', filePath: path.resolve(__dirname, 'src/ui/system-bar.ios.tsx') };
  const part = platform === 'web' && OWN.test(ctx.originModulePath) ? /^react-native-web\/dist\/exports\/(Pressable|Switch)$/.exec(name)?.[1] : null;
  if (part) return { type: 'sourceFile', filePath: path.resolve(__dirname, `scripts/web-preview/${part}.js`) };
  if (platform === 'web' && WEB_EMPTY.test(name)) return { type: 'empty' };
  if (platform === 'web' && name === 'expo-file-system') return { type: 'sourceFile', filePath: path.resolve(__dirname, 'scripts/web-preview/file-system.js') };
  if (platform === 'web' && name === 'react-native-view-shot') return { type: 'sourceFile', filePath: path.resolve(__dirname, 'scripts/web-preview/view-shot.js') };
  if (platform === 'web' && name === 'expo-secure-store') return { type: 'sourceFile', filePath: path.resolve(__dirname, 'scripts/web-preview/secure-store.js') };
  return resolveDefault ? resolveDefault(ctx, name, platform) : ctx.resolveRequest(ctx, name, platform);
};
