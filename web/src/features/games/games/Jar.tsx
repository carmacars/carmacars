'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { jarCookies, jarRound, jarVerdict } from '../rules';
import type { GameProps } from '../GamePopup';

// Cookie jar (7343, REQ-1250): a jar of cookies, three guesses of how many. Pick one and the lid lifts and the cookies are
// counted. Right guess or not, the prize is the one the database drew; the jar is for show. With reduced motion the count
// shows at once.
export default function Jar({ prize, reduced, onReveal }: GameProps) {
  const round = useMemo(() => jarRound(Math.random), []);
  const cookies = useMemo(() => jarCookies(round.count, Math.random), [round.count]);
  const [guess, setGuess] = useState<number | null>(null);
  const [shown, setShown] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  function pick(g: number) {
    if (guess !== null) return;
    setGuess(g);
    if (reduced) { setShown(round.count); timers.current.push(setTimeout(onReveal, 700)); return; }
    const step = Math.max(1, Math.ceil(round.count / 24));
    for (let n = step, t = 0; ; n += step, t += 45) {
      const v = Math.min(n, round.count);
      timers.current.push(setTimeout(() => setShown(v), 400 + t));
      if (v >= round.count) { timers.current.push(setTimeout(onReveal, 400 + t + 1200)); break; }
    }
  }
  const done = guess !== null && shown >= round.count;
  const verdict = guess === null ? null : jarVerdict(guess, round.count);
  return (
    <div className="ccg-stage">
      <div className={`ccg-jar${guess !== null ? ' is-open' : ''}`} aria-hidden="true">
        <span className="ccg-jar__lid" />
        <span className="ccg-jar__glass">
          {cookies.map((c, i) => <span key={i} className={`ccg-cookie${guess === null || i < shown ? ' is-in' : ' is-out'}`} style={{ left: `${c.x}%`, bottom: `${c.y}%`, transform: `translate(-50%, 0) rotate(${c.turn}deg)` }} />)}
        </span>
        {guess !== null ? <b className="ccg-jar__count" data-testid="jar-count">{shown}</b> : null}
      </div>
      <p className="ccg-live" aria-live="polite">{done ? <>{verdict === 'spot' ? 'Spot on! ' : verdict === 'close' ? 'So close! ' : 'Not quite, but '}There were {round.count} cookies. You win <b>{prize.label}</b></>
        : guess !== null ? 'Counting the cookies...' : 'How many cookies are in the jar? Every guess wins a prize.'}</p>
      <div className="ccg-row ccg-row--3">
        {round.choices.map((g, i) => (
          <button key={g} type="button" className="btn btn--primary" onClick={() => pick(g)} disabled={guess !== null}
            data-testid={i === 0 ? 'game-action' : `game-guess-${i + 1}`} title={guess !== null ? 'You already guessed' : undefined}>{g}</button>
        ))}
      </div>
    </div>
  );
}
