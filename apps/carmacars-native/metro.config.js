// The bundler also reads the website's own source (the mobile API's contract and the pure rule files re-exported by src/shared.ts or
// imported by the portal counterparts), so the app and the site share one copy of each. Those files import nothing from
// packages; anything they might need is looked up in this app's node_modules, never in web/.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// REQ-844: the app shares many pure rule files of the site (any folder of web/src, imported by relative path), so the
// bundler watches web/src as a whole rather than a list that every slice must keep in step
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../../web/src')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
