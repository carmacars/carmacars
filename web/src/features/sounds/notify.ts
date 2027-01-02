'use client';
import { showPill } from '@/lib/pill';
import { desktopNotice } from './desktop';
import { canPlay, playSound } from './play';
import { cue, PLAYED_KEY, popupHelp, type SoundKind } from './sounds';

const MS = 6000;
const looking = () => document.visibilityState === 'visible' && document.hasFocus();

/** The alert behind a mark: its words and page (the row the Alerts page lists). */
async function alertRow(at: number): Promise<{ title: string; url: string | null } | null> {
  const r = await fetch('/api/alerts/latest', { cache: 'no-store', credentials: 'same-origin' })
    .then((x) => (x.ok ? (x.json() as Promise<{ latest: { title: string; url: string | null; created_at: string } | null }>) : null)).catch(() => null);
  const l = r?.latest;
  return l && Math.abs(Date.parse(l.created_at) - at) <= 1 ? l : null;
}

/** REQ-1192: the one place a new thing is told: the sound, the line on screen and the computer's notification together, with
 *  the words of its row in Alerts. The line used to run out after 6 seconds in a tab nobody was looking at, so the person
 *  heard the sound and found nothing: now its time starts when they come back to the tab. */
export async function notify(o: { kind: SoundKind; sound: boolean; id: string; alertAt: number | null }): Promise<void> {
  const row = o.alertAt ? await alertRow(o.alertAt) : null;
  const c = cue(o.kind, o.sound && canPlay());
  const title = row?.title ?? c.pill!;
  const away = !looking();
  // a computer that shows no pop-up of its own says so, with what to do about it
  const help = popupHelp('Notification' in window ? Notification.permission : null);
  const line = showPill({ message: title, detail: help ?? undefined, href: row?.url, tone: 'info', ms: away ? 0 : MS });
  if (away) {
    const back = () => {
      if (!looking()) return;
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
      line.update({ ms: MS });
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
  }
  // an alert mark is what the push carries, whether or not its words could be read just now (else: two pop-ups)
  void desktopNotice(title, `cc-${o.id}`, o.alertAt !== null);
  // a tab not clicked yet cannot play: it leaves the sound to a tab that can
  if (!c.sound) return;
  try {
    if (window.localStorage.getItem(PLAYED_KEY) === o.id) return; // another tab played it
    window.localStorage.setItem(PLAYED_KEY, o.id);
  } catch { /* private mode: play here */ }
  playSound(o.kind);
}
