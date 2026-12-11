// The bundler also reads the website's features folder (the mobile API's contract and the pure word and rule files the
// app imports), so the app and the site share one copy of each. Those files import nothing from packages; anything
// they might need later is looked up in this app's node_modules, never in web/.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// the app imports the website's no-import word and rule files from web/src (features, lib, a few components)
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../../web/src'), path.resolve(__dirname, '../../web/public/brand')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
