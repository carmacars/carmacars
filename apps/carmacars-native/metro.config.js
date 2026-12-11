// The bundler also reads five folders of the website (the mobile API's contract and four pure rule files, re-exported
// by src/shared.ts), so the app and the site share one copy of each. Those files import nothing from packages; anything
// they might need later is looked up in this app's node_modules, never in web/.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const web = path.resolve(__dirname, '../../web/src/features');
const config = getDefaultConfig(__dirname);
// REQ-844: the whole of features and lib, so each slice shares the site's pure rule files without editing this list
// (a shared file still imports nothing from packages or '@/': scripts/check-app.mjs checks every one).
config.watchFolders = [...(config.watchFolders ?? []), web, path.resolve(__dirname, '../../web/src/lib')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
