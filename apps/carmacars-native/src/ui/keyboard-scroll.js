// REQ-1323 (Dec 25: a field low on a page lay under the keyboard, on every form): what every up and down ScrollView of the app
// does about the keyboard on an iPhone and an iPad (src/rn.js gives it to them all).
//   on a page          the phone's own way: room under the last line, and the field somebody types in moves above the keyboard
//   in ui/keyboard's   that view already makes itself lower; here the field is only brought back into what is left
// An iPhone Duo that is opened says a keyboard comes when there is none: the room made for that one is taken away again.
const React = require('react');
const RN = require('react-native');

/** undefined: no KeyboardAvoidingView around this; null: one, without a keyboard now; { y }: the keyboard's upper edge */
const InKeyboard = React.createContext(undefined);
const field = () => RN.TextInput.State.currentlyFocusedInput();
let ghosts = 0; const hear = new Set(); let listens = false;
const onGhost = (f) => {
  if (!listens) { listens = true; let t; const stop = () => clearTimeout(t); RN.Keyboard.addListener('keyboardDidShow', () => { stop(); t = setTimeout(() => { if (field() == null) { ghosts++; hear.forEach((g) => g()); } }, 1500); }); RN.Keyboard.addListener('keyboardWillHide', stop); }
  hear.add(f); return () => hear.delete(f);
};
function KeyedScroll({ ref, ...props }) {
  const kb = React.useContext(InKeyboard); const me = React.useRef(null); const at = React.useRef(0);
  const ghost = React.useSyncExternalStore(onGhost, () => ghosts);
  const y = kb?.y;
  React.useEffect(() => {
    if (y === undefined) return undefined;
    const t = setTimeout(() => field()?.measureInWindow((_x, top, _w, h) => { const over = top + h + 12 - y; if (over > 0) me.current?.scrollTo({ y: at.current + over, animated: true }); }), 450);
    return () => clearTimeout(t);
  }, [y]);
  const both = React.useCallback((v) => { me.current = v; if (typeof ref === 'function') return ref(v); if (ref) ref.current = v; return undefined; }, [ref]);
  // any change of this value puts the room at the list's foot back to it
  const inset = ghost ? { ...props.contentInset, bottom: (props.contentInset?.bottom ?? 0) + (ghost % 2 ? 0.01 : 0) } : props.contentInset;
  return React.createElement(RN.ScrollView, { automaticallyAdjustKeyboardInsets: kb === undefined, ...props, contentInset: inset, ref: both, onScroll: (e) => { at.current = e.nativeEvent.contentOffset.y; props.onScroll?.(e); } });
}
const ScrollView = RN.Platform.OS === 'ios' ? (props) => React.createElement(props.horizontal ? RN.ScrollView : KeyedScroll, props) : RN.ScrollView;
module.exports = { InKeyboard, ScrollView };
