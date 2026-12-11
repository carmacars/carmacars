// The bundler also reads the website's features folder (the mobile API's contract and the pure word and rule files the
// app imports), so the app and the site share one copy of each. Those files import nothing from packages; anything
// they might need later is looked up in this app's node_modules, never in web/.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const web = path.resolve(__dirname, '../../web/src/features');
const config = getDefaultConfig(__dirname);
// REQ-844: the whole features folder, so each screen group's shared no-import word and rule files need no edit here
config.watchFolders = [...(config.watchFolders ?? []), web];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
