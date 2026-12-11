// The bundler also reads the website's own source (the mobile API's contract and the pure rule files re-exported by src/shared.ts or
// imported by the portal counterparts), so the app and the site share one copy of each. Those files import nothing from
// packages; anything they might need is looked up in this app's node_modules, never in web/.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// REQ-844: the whole of web/src, so each slice shares the site's pure rule files without editing a list (a shared file
// still imports nothing from packages or '@/': scripts/check-app.mjs checks every one).
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../../web/src')];
config.watchFolders.push(path.resolve(__dirname, '../../web/public/brand'));
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
