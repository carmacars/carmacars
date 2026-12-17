'use client';
import { useEffect, useState } from 'react';
import { BrandMark } from '@/components/BrandMark';

// The short branded launch screen (queue 242): when the site opens as an installed app (home-screen icon, display-mode
// standalone), the mark turns like a key on the brand gradient and fades, 1.15 s in all (queue 242: 1.2 s at most), once per session. Browsers never see it, and the
// store app has its own native splash. Skipped with reduced motion.
export function LaunchScreen() {
  const [phase, setPhase] = useState<'off' | 'on' | 'out'>('off');
  useEffect(() => {
    try {
      const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (!standalone || document.documentElement.dataset.shell === 'app' || sessionStorage.getItem('cc-launch') || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      sessionStorage.setItem('cc-launch', '1');
    } catch { return; }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time launch screen, decided in the browser only
    setPhase('on');
    const a = window.setTimeout(() => setPhase('out'), 850), b = window.setTimeout(() => setPhase('off'), 1150);
    return () => { window.clearTimeout(a); window.clearTimeout(b); };
  }, []);
  if (phase === 'off') return null;
  return <div className="launch" data-out={phase === 'out' ? '' : undefined} aria-hidden="true"><span className="launch__key"><BrandMark size={72} /></span></div>;
}
