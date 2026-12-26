// React Native as the app's own code sees it (metro.config.js sends 'react-native' here from app/ and src/).
// REQ-1323 (the owner, Dec 24: "text overlapping"): the phone's text size setting multiplies every word, up to three times.
// Nothing set a limit, so tiles, tables and bars overran. Words still grow with the setting, up to one and a half times;
// every screen is looked at in that size (scripts/look.mjs --text 1.5). A Text can set its own limit.
const React = require('react');
const RN = require('react-native');

const MOST = 1.5;
const limited = (name) => {
  const Limited = (props) => React.createElement(RN[name], { maxFontSizeMultiplier: MOST, ...props });
  Limited.displayName = name;
  // what stands on React Native's own part (TextInput.State): without it every chat and form with a keyboard stopped (Dec 25)
  Object.defineProperty(Limited, 'State', { get: () => RN[name].State });
  return Limited;
};
// a ScrollView makes room for the keyboard (ui/keyboard-scroll.js), asked for only when a page draws one
const ScrollView = (props) => React.createElement(require('./ui/keyboard-scroll.js').ScrollView, props);
// everything else is React Native's own, still loaded only when it is asked for
module.exports = Object.create(RN, {
  Text: { value: limited('Text'), enumerable: true },
  TextInput: { value: limited('TextInput'), enumerable: true },
  ScrollView: { value: ScrollView, enumerable: true },
  // REQ-1427: the website's press and its on/off switch (touch/index.tsx)
  Pressable: { get: () => require('./touch').Pressable, enumerable: true },
  Switch: { get: () => require('./touch').Switch, enumerable: true }
});
