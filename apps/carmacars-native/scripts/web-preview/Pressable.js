// REQ-1427: the web preview's babel step takes Pressable straight from react-native-web, past src/rn.js: here it is the app's own again
module.exports = { __esModule: true, get default() { return require('../../src/touch').Pressable; } };
