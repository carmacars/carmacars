'use client';
// React pieces of the motion kit (release 48 AN). Portable: React only. Styles: tokens.css and motion.css next to this.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { motionPaused, setMotionPaused, startMotion, type MotionHooks } from './runtime.ts';

/** Mount once in the root layout. */
export function MotionRuntime({ hooks }: { hooks?: MotionHooks }) {
  const key = JSON.stringify(hooks ?? {});
  useEffect(() => startMotion(JSON.parse(key) as MotionHooks), [key]);
  return null;
}

const PAUSE_EVENT = 'mo-motion-change';
const subscribePause = (cb: () => void) => { window.addEventListener(PAUSE_EVENT, cb); return () => window.removeEventListener(PAUSE_EVENT, cb); };

/** The pause control (WCAG 2.2.2 Pause, Stop, Hide): stops every animation on the site, remembered in this browser. */
export function MotionPauseToggle({ className = '', labels = ['Pause animations', 'Play animations'] }: { className?: string; labels?: [string, string] }) {
  const paused = useSyncExternalStore(subscribePause, motionPaused, () => false);
  return (
    <button type="button" className={className} aria-pressed={paused} onClick={() => { setMotionPaused(!paused); window.dispatchEvent(new Event(PAUSE_EVENT)); }} data-testid="motion-pause">
      {paused ? labels[1] : labels[0]}
    </button>
  );
}

/** Two icons in one place: the outgoing one blurs as it fades (design.css .k-icon-swap). `on` picks the second. */
export function IconSwap({ on, first, second, className = '' }: { on: boolean; first: ReactNode; second: ReactNode; className?: string }) {
  return (
    <span className={`k-icon-swap ${className}`.trim()} aria-hidden="true">
      <span data-on={String(!on)}>{first}</span>
      <span data-on={String(on)}>{second}</span>
    </span>
  );
}

/** REQ-1003 (labor illusion): while a long wait runs (`on`), say what is being done, one line at a time, after a short
 *  pause so a quick answer never shows it. */
export function WorkSteps({ on, steps, after = 900, every = 1500 }: { on: boolean; steps: readonly string[]; after?: number; every?: number }) {
  return <p className="mo-work" role="status" aria-live="polite" data-testid="mo-work">{on ? <WorkRun steps={steps} after={after} every={every} /> : null}</p>;
}
function WorkRun({ steps, after, every }: { steps: readonly string[]; after: number; every: number }) {
  const [i, setI] = useState(-1);
  useEffect(() => {
    const t0 = window.setTimeout(() => setI(0), after);
    const t = window.setInterval(() => setI((n) => (n < 0 ? n : Math.min(steps.length - 1, n + 1))), every);
    return () => { window.clearTimeout(t0); window.clearInterval(t); };
  }, [steps.length, after, every]);
  return <>{i >= 0 ? steps[i] : ''}</>;
}
