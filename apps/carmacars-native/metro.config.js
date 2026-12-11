// The bundler also reads folders of the website (the mobile API's contract and the pure rule and word files that
// src/shared.ts and src/logic/renter/shared.ts re-export), so the app and the site share one copy of each. Those files import nothing from packages; anything
// they might need later is looked up in this app's node_modules, never in web/.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const web = path.resolve(__dirname, '../../web/src/features');
const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), ...['mobile-api', 'vin', 'handover', 'notifications', 'live-map', 'design', 'walkthrough', 'money', 'rideshare', 'reviews', 'booking', 'portal'].map((d) => path.join(web, d)), path.resolve(__dirname, '../../web/src/components/portal-ui'), path.resolve(__dirname, '../../web/src/lib')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
