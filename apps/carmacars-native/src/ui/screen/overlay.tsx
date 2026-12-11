import { createContext, Fragment, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ClientComp } from '@/ui/clients/types';
import { activity } from './activity';

// REQ-844: parts the website keeps fixed on screen (the phone dock, minimized calls) draw above the page, outside its
// scroll view. A page host collects them; a part outside any host draws in place.
type Put = (key: string, node: ReactNode | null) => void;
const Host = createContext<Put | null>(null);

export function OverlayHost({ children }: { children: ReactNode }) {
  const [parts, setParts] = useState<Record<string, ReactNode>>({});
  const put = useCallback<Put>((key, node) => setParts((m) => {
    const next = { ...m };
    if (node == null) delete next[key]; else next[key] = node;
    return next;
  }), []);
  return (
    <Host.Provider value={put}>
      <View style={s.fill} onStartShouldSetResponderCapture={() => { activity.bump(); return false; }}>
        {children}
        <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          {Object.entries(parts).map(([k, n]) => <Fragment key={k}>{n}</Fragment>)}
        </View>
      </View>
    </Host.Provider>
  );
}

function Floating({ children }: { children: ReactNode }) {
  const put = useContext(Host);
  const key = useId();
  useEffect(() => { put?.(key, children); });
  useEffect(() => () => put?.(key, null), [put, key]);
  return put ? null : <>{children}</>;
}

/** A client counterpart that floats above its page. */
export function floating<P>(Comp: ClientComp<P>): ClientComp<P> {
  const Float: ClientComp<P> = (props) => <Floating><Comp {...props} /></Floating>;
  return Float;
}

const s = StyleSheet.create({ fill: { flex: 1 } });
