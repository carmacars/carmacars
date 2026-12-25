import { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView as Kept, TextInput, type KeyboardAvoidingViewProps } from 'react-native';

// an iPhone Duo that is opened says a keyboard comes, at the height of its folded screen, when there is none: only a keyboard
// for a field somebody types in counts
const typing = () => TextInput.State.currentlyFocusedInput() != null;
/** Keeps its content above the keyboard, while there is one. REQ-1323: with React Native's own the chat's box stood in the
 *  middle of the screen on an iPhone Duo that was opened, with no keyboard under it. */
export function KeyboardAvoidingView(props: KeyboardAvoidingViewProps) {
  const [up, setUp] = useState(() => Keyboard.isVisible() && typing());
  useEffect(() => {
    const subs = [Keyboard.addListener('keyboardWillShow', () => setUp(typing())), Keyboard.addListener('keyboardDidShow', () => setUp(typing())), Keyboard.addListener('keyboardWillHide', () => setUp(false)), Keyboard.addListener('keyboardDidHide', () => setUp(false))];
    return () => subs.forEach((x) => x.remove());
  }, []);
  return <Kept {...props} enabled={up} />;
}
