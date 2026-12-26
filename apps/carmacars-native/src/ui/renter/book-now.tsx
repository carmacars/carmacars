import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAct, useApp } from '@/app-state';
import { BOOK_NOW, bookNowWords, itemLabel, itemState, popupDue, popupKey, type InstantPath } from '@/logic/renter/shared';
import { getFlag, setFlag } from '@/native';
import { color, font, radius, space, textSize, type } from '@/theme';
import { Button, Notice, P, Small } from '@/ui/kit';
import { Sheet } from '@/ui/book/parts';
import { useGo } from '@/ui/renter/parts';
import { forgetTrip } from '@/ui/renter/load';

// REQ-1420: "Book right away", the final step of a request, as the website shows it (BookNow.tsx, book-now.ts).

/** Request sent, what is left, then the offer: a tick or an empty circle for each. */
export function BookNowSteps({ path }: { path: InstantPath }) {
  const Line = ({ on, label, note }: { on: boolean; label: string; note?: string }) => (
    <View style={s.line} accessible accessibilityLabel={`${label}, ${note ?? (on ? 'done' : 'to do')}`}>
      <View style={[s.mark, on && s.on]}>{on ? <Text style={s.tick}>✓</Text> : null}</View>
      <Text style={[type.body, { flex: 1, color: on ? color.muted : color.ink, fontFamily: on ? font.text : font.semi }]}>{label}{note ? <Text style={type.small}>, {note}</Text> : null}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.sm, marginBottom: space.md }} testID="book-now-steps">
      <Line on label={BOOK_NOW.sent} />
      {path.items.map((i) => <Line key={i.key} on={i.state === 'done'} label={itemLabel(i)} note={i.state === 'again' || i.state === 'checking' ? itemState(i) : undefined} />)}
      <Line on={false} label={BOOK_NOW.offer} />
    </View>
  );
}

/** Finish (opens the page with what is left), or get the offer when nothing is left. */
export function BookNowButton({ number, path, onGo }: { number: string; path: InstantPath; onGo?: () => void }) {
  const { api } = useApp();
  const go = useGo();
  const { busy, error, act } = useAct();
  const w = bookNowWords(path);
  if (!w?.cta) return null;
  const press = async () => {
    if (path.state === 'todo') { onGo?.(); go(`/account/bookings/${number}/verify`); return; }
    const r = await act('now', () => api.call('renter.bookNow', { params: { number } }));
    if (r.ok) { onGo?.(); forgetTrip(); go(r.next ?? `/account/bookings/${number}/offer`); }
  };
  return (<>
    {error ? <Notice tone="warn">{error}</Notice> : null}
    <Button label={busy ? BOOK_NOW.working : w.cta} busy={!!busy} onPress={() => void press()} testID="book-now-go" />
  </>);
}

/** The pop-up over an open request: at most once a day for each request, closed with one tap. */
export function BookNowPopup({ number, path, car }: { number: string; path: InstantPath | null | undefined; car: string }) {
  const [open, setOpen] = useState(false);
  const w = bookNowWords(path);
  const can = !!w?.cta;
  useEffect(() => {
    if (!can) return;
    let live = true;
    const t = setTimeout(() => void getFlag(popupKey(number)).then((seen) => {
      if (!live || !popupDue(path, seen, Date.now())) return;
      void setFlag(popupKey(number), String(Date.now()));
      setOpen(true);
    }), 600);
    return () => { live = false; clearTimeout(t); };
  }, [number, can]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!path || !w?.cta) return null;
  const close = () => setOpen(false);
  return (
    <Sheet open={open} onClose={close} title={BOOK_NOW.title} label={BOOK_NOW.full}>
      <View testID="book-now-popup">
        <Text style={s.kicker}>{BOOK_NOW.kicker}</Text>
        <Small style={{ marginBottom: space.sm }}>{`${car} · ${number}`}</Small>
        <P>{w.text}</P>
        <BookNowSteps path={path} />
        <BookNowButton number={number} path={path} onGo={close} />
        <Button label={BOOK_NOW.skip} variant="outline" onPress={close} testID="book-now-later" />
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  kicker: { ...type.small, color: color.red, fontFamily: font.semi },
  line: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  mark: { width: 24, height: 24, borderRadius: radius.pill, borderWidth: 2, borderColor: color.quiet, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: color.ink, borderColor: color.ink },
  tick: { color: color.white, fontSize: textSize.sm, lineHeight: 16, fontFamily: font.semi }
});
