'use client';
import { useEffect, useRef, useState } from 'react';
import { PUMP_TARGET, pumpCents, pumpEnd, pumpMoney, type PumpKnots } from '../rules';
import type { GameProps } from '../GamePopup';

// The gas pump (5600, REQ-730): the one game of skill. Start, and the meter runs to $100.00 in under 5 seconds; it speeds
// up, slows down, creeps and jumps near the end. Stop on exactly $100.00 to win the prize drawn for the play. The
// database draws the meter at Start and reads it at the stop (the browser only draws it), so the result shown is the
// database's. The stop is taken on the press itself (pointer down, or Space or Enter), not on release.
export default function Pump({ prize, onReveal, pump, onLose }: GameProps) {
  const [state, setState] = useState<'ready' | 'starting' | 'running' | 'checking' | 'done'>('ready');
  const [cents, setCents] = useState(0);
  const [result, setResult] = useState<{ cents: number; won: boolean } | null>(null);
  const [problem, setProblem] = useState('');
  const run = useRef<{ knots: PumpKnots; t0: number; raf: number; stopped: boolean } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => { if (run.current) cancelAnimationFrame(run.current.raf); timers.current.forEach(clearTimeout); }, []);

  async function start() {
    if (state !== 'ready' || !pump) return;
    setState('starting'); setProblem('');
    const knots = await pump.go().catch(() => null);
    if (!knots) { setState('ready'); setProblem('The pump did not start. Check your connection and try again.'); return; }
    const r = { knots, t0: performance.now(), raf: 0, stopped: false };
    run.current = r;
    setState('running');
    const end = pumpEnd(knots);
    const tick = () => {
      if (r.stopped) return;
      const ms = performance.now() - r.t0;
      setCents(pumpCents(knots, ms));
      if (ms >= end) { void stop(end); return; }
      r.raf = requestAnimationFrame(tick);
    };
    r.raf = requestAnimationFrame(tick);
  }

  async function stop(at?: number) {
    const r = run.current;
    if (!r || r.stopped || !pump) return;
    const ms = Math.floor(at ?? performance.now() - r.t0);
    r.stopped = true;
    cancelAnimationFrame(r.raf);
    setCents(pumpCents(r.knots, ms));
    setState('checking');
    // one retry with the same stop: the database answers a second stop with 'over', so it can never win twice
    const res = (await pump.stop(ms).catch(() => null)) ?? (await pump.stop(ms).catch(() => null));
    if (!res) { setState('done'); setProblem('We could not check your stop. Close this and try another game later.'); return; }
    setCents(res.cents); setResult(res); setState('done');
    timers.current.push(setTimeout(() => (res.won ? onReveal() : onLose?.(res.cents)), 1400));
  }

  const over = result && !result.won ? (result.cents > PUMP_TARGET ? 'over' : 'under') : null;
  return (
    <div className="ccg-stage">
      <div className={`ccg-pump${result ? (result.won ? ' is-won' : ' is-lost') : ''}`} aria-hidden={state === 'running' ? 'true' : undefined}>
        <span className="ccg-pump__label">Sale</span>
        <output className="ccg-pump__meter" data-testid="pump-meter">{pumpMoney(cents)}</output>
        <span className="ccg-pump__goal">Stop on {pumpMoney(PUMP_TARGET)}</span>
        <span className="ccg-pump__nozzle" />
      </div>
      <p className="ccg-live" aria-live="polite" data-testid="pump-result">
        {result ? (result.won ? <>Exactly {pumpMoney(PUMP_TARGET)}! You win <b>{prize.label}</b></>
          : <>You stopped at {pumpMoney(result.cents)}: {over === 'over' ? `${pumpMoney(result.cents - PUMP_TARGET)} over` : `${pumpMoney(PUMP_TARGET - result.cents)} short`}.</>)
          : state === 'checking' ? 'Checking your stop...' : state === 'running' ? 'Stop it on $100.00!' : 'Press Start, then Stop on exactly $100.00.'}
      </p>
      {problem && <p className="ccg-err" role="alert">{problem}</p>}
      {state === 'ready' || state === 'starting'
        ? <button type="button" className="btn btn--primary ccg-play" onClick={start} disabled={state === 'starting'} title={state === 'starting' ? 'Wait for the pump to start' : undefined} data-testid="game-action">{state === 'starting' ? 'Starting...' : 'Start the pump'}</button>
        : <button type="button" className="btn btn--primary ccg-play ccg-pump__stop" disabled={state !== 'running'} title={state !== 'running' ? 'The pump has stopped: wait for the result' : undefined} data-testid="pump-stop"
            onPointerDown={(e) => { e.preventDefault(); void stop(); }} onClick={() => void stop()}
            onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); void stop(); } }}>Stop</button>}
    </div>
  );
}
