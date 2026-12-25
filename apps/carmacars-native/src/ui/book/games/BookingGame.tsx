import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { bookingIneligible, claimWait, GAME_OFFER as O, savedWords, type GameCfg } from '@/logic/book/web';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, useReducedMotion } from '@/ui/kit';
import { GameSheet, type Claimed } from './GameSheet';
import { markClosed, memory, rememberClaim, visitorId, wasClosed } from './memory';

// The discount game of the request form (the website's BookingGame.tsx, migration 0081): anyone who has not claimed a
// prize is offered "Play for a discount on this booking" on the add-ons and review steps (never to staff: the server
// says who may). The offer is decided after the form opens and shows only with a step that starts after that, so
// nothing on the screen moves. It never blocks the booking: a won code goes in the promo code box (the quote applies
// it with its own rules) and the price changes; closing it goes on with the booking.
export interface BookingGameArgs { /** never offered here (REQ-1306: the customer tablet) */ off?: boolean; step: number; steps: number[]; first: string; email: string; phone: string; promoApplied: boolean; applied: string; onCode: (code: string) => void }

export function useBookingGame(a: BookingGameArgs): { card: (step: number) => ReactNode; popup: ReactNode } {
  const { api } = useApp();
  const reduced = useReducedMotion();
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<'offer' | 'closed' | 'won'>('offer');
  const [code, setCode] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [lastStep, setLastStep] = useState(a.step);
  const [shownOn, setShownOn] = useState<number[]>([]);
  if (a.step !== lastStep) {
    setLastStep(a.step);
    if (ready && a.steps.includes(a.step) && !shownOn.includes(a.step)) setShownOn([...shownOn, a.step]);
  }

  // may this person play here? (the settings, this phone, then the server: staff, claimed)
  const off = !!a.off;
  useEffect(() => {
    if (off) return;
    let live = true;
    // a moment after the form opens (the website asks in idle time)
    const task = setTimeout(() => {
      void (async () => {
        if (wasClosed()) return;
        const cfg = await api.call('book.game', { body: { action: 'cfg', p: {} } });
        const mem = await memory();
        if (!live || !cfg.ok || bookingIneligible({ cfg: cfg.data as unknown as GameCfg | null, mem, path: '/book', now: Date.now() })) return;
        const r = await api.call('book.game', { body: { action: 'start', p: { vid: await visitorId(), context: 'booking', dry: true } } });
        const j = r.ok ? (r.data as { ok?: boolean; reason?: string; saved?: string | null; again_after?: string } | null) : null;
        if (!live || !j) return;
        if (!j.ok) { if (j.reason === 'claimed') void rememberClaim(j.again_after); return; }
        setSaved(j.saved ?? null);
        setWaiting(claimWait(mem, Date.now()) !== null);
        setReady(true);
      })();
    }, 800);
    return () => { live = false; clearTimeout(task); };
  }, [api]);

  const done = useCallback((how: 'closed' | 'claimed' | 'failed') => {
    setOpen(false);
    if (how === 'claimed') return;
    setState((x) => (x === 'won' ? x : 'closed'));
    markClosed();
  }, []);
  const claimed = (c: Claimed) => { setCode(c.code); setState('won'); a.onCode(c.code); };

  const offerOn = (step: number) => ready && shownOn.includes(step) && (state === 'won' || (state === 'offer' && !a.promoApplied && !waiting));
  const card = (step: number): ReactNode => {
    if (!offerOn(step)) return null;
    if (state === 'won') return (
      <Appear><View style={s.offer} testID="booking-game-won" accessibilityLiveRegion="polite">
        <Text style={s.title}>{O.won(code)}</Text><Text style={type.small}>{a.applied}</Text>
      </View></Appear>);
    return (
      <Appear><View style={s.offer} testID="booking-game">
        <Text style={s.title}>{saved ? savedWords({ label: saved }) : O.title}</Text>
        <Text style={type.small}>{saved ? O.savedBody : O.body}</Text>
        <View style={s.row}>
          <Button label={saved ? O.useIt : O.play} onPress={() => setOpen(true)} testID="booking-game-play" />
          <Button label={O.no} variant="outline" onPress={() => done('closed')} testID="booking-game-no" />
        </View>
      </View></Appear>);
  };
  const popup = open ? <GameSheet prefill={{ first: a.first, email: a.email, phone: a.phone }} applied={code ? a.applied : undefined} reduced={reduced} onDone={done} onClaimed={claimed} /> : null;
  return { card, popup };
}

const s = StyleSheet.create({
  offer: { borderWidth: 1.5, borderColor: color.ink, borderRadius: radius.md, padding: space.md, gap: space.xs, marginTop: space.md, backgroundColor: color.white },
  title: { ...type.body, fontFamily: font.semi, color: color.ink },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center', marginTop: space.xs, flexWrap: 'wrap' }
});
