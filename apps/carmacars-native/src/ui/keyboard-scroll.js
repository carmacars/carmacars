// REQ-1323 (Dec 25: a field low on a page lay under the keyboard, on every form): what every up and down ScrollView of the app
// does about the keyboard on an iPhone and an iPad (src/rn.js gives it to them all).
//   on a page          the phone's own way: room under the last line, and the field somebody types in moves above the keyboard,
//                      with its whole box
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
  const kb = React.useContext(InKeyboard); const me = React.useRef(null); const at = React.useRef(0); const moved = React.useRef(false);
  const ghost = React.useSyncExternalStore(onGhost, () => ghosts);
  const y = kb?.y;
  React.useEffect(() => {
    if (y === undefined) return undefined;
    const t = setTimeout(() => field()?.measureInWindow((_x, top, _w, h) => { const over = top + h + 12 - y; if (over > 0) me.current?.scrollTo({ y: at.current + over, animated: true }); }), 450);
    return () => clearTimeout(t);
  }, [y]);
  // the phone's own way brings the words clear of the keyboard, not the box around them (a staff conversation on an iPad, Dec 26)
  const page = kb === undefined && props.automaticallyAdjustKeyboardInsets !== false;
  React.useEffect(() => {
    if (!page) return undefined;
    let t; const stop = () => clearTimeout(t);
    const up = RN.Keyboard.addListener('keyboardDidShow', (e) => { stop(); t = setTimeout(() => {
      // a page that never moved has not said its place, which is above 0 under the system's bar
      const f = field(); if (!f || !moved.current || !me.current || me.current.contains?.(f) === false) return;
      f.measureInWindow((_x, top, _w, h) => { const over = Math.min(top + h + 20 - e.endCoordinates.screenY, top - 160); if (over > 0) me.current?.scrollTo({ y: at.current + over, animated: true }); });
    }, 450); });
    const down = RN.Keyboard.addListener('keyboardWillHide', stop);
    return () => { stop(); up.remove(); down.remove(); };
  }, [page]);
  const both = React.useCallback((v) => { me.current = v; if (typeof ref === 'function') return ref(v); if (ref) ref.current = v; return undefined; }, [ref]);
  // REQ-1435: after a form gives way to one line ("Signed"), an iPhone leaves the page where it was, with that line under the
  // title bar. What fits on the screen starts at its top again (a place above 0 is the list's top, CarmaListTop)
  const room = React.useRef(0);
  const shrunk = (w, h) => { if (moved.current && at.current > 0 && room.current > 0 && h <= room.current && !field()) me.current?.scrollTo({ y: -1000, animated: true }); props.onContentSizeChange?.(w, h); };
  // any change of this value puts the room at the list's foot back to it
  const inset = ghost ? { ...props.contentInset, bottom: (props.contentInset?.bottom ?? 0) + (ghost % 2 ? 0.01 : 0) } : props.contentInset;
  return React.createElement(RN.ScrollView, { automaticallyAdjustKeyboardInsets: kb === undefined, ...props, contentInset: inset, ref: both, onContentSizeChange: shrunk, onLayout: (e) => { room.current = e.nativeEvent.layout.height; props.onLayout?.(e); }, onScroll: (e) => { moved.current = true; at.current = e.nativeEvent.contentOffset.y; props.onScroll?.(e); } });
}
const ScrollView = RN.Platform.OS === 'ios' ? (props) => React.createElement(props.horizontal ? RN.ScrollView : KeyedScroll, props) : RN.ScrollView;
module.exports = { InKeyboard, ScrollView };
