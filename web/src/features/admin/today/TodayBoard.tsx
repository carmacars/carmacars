import Link from '@/components/Link';
import type { ReactNode } from 'react';
import { PuIcon } from '@/components/portal-ui/icons';
import { LiveWait } from '../shell/LiveWait';
import type { BoardTile } from './board';

export { boardTiles, type BoardTile, type Dash } from './board';

// Admin > To do, the top (admin portal design, October 25, 2026; the owner: "extremely easy to use"): a dark band with
// the day, how much needs you, and a board of counts: requests waiting (with the oldest one's live timer), today's
// pickups and returns, payments to chase, deposits to settle, staff tasks and alerts. Each count is one link to where
// the work is done; a count that needs someone now is red and says so in words. The figures come from the same reads
// as Overview (dashboard) and To do (admin_todo); nothing is worked out here.

const greeting = (name: string | null) => {
  const h = Number(new Intl.DateTimeFormat('en-CA', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Toronto' }).format(new Date()));
  const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  // 0324: the name as given (app/admin/page.tsx greetName: the greeting name whole, else the first name)
  return name ? `${part}, ${name}` : part;
};
export const dayWords = () => new Intl.DateTimeFormat('en-CA', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/Toronto' }).format(new Date());

export function TodayBoard({ name, lead, tiles, actions }: { name: string | null; lead: ReactNode; tiles: BoardTile[]; actions?: ReactNode }) {
  return (
    <section className="adm-today" aria-labelledby="today-h" data-testid="today-board">
      <div className="adm-today__head">
        <div className="adm-today__text">
          <p className="adm-today__day">{dayWords()} <span aria-hidden="true">/</span> {greeting(name)}</p>
          <h1 className="adm-today__title" id="today-h">To do</h1>
          <p className="adm-today__lead" data-testid="today-lead">{lead}</p>
        </div>
        {actions && <div className="adm-today__actions">{actions}</div>}
      </div>
      <ul className="adm-board" aria-label="Today in numbers">
        {/* order: the counts, a fixed order */ tiles.map((t) => (
          <li key={t.key} className={t.count === 0 ? 'is-none' : undefined}>
            <Link prefetch={false} href={t.href} className={`adm-board__tile${t.urgent ? ' is-urgent' : ''}${t.count === 0 ? ' is-zero' : ''}`} data-testid={`today-tile-${t.key}`}>
              <span className="adm-board__top"><span className="adm-board__icon"><PuIcon name={t.icon} /></span><span className="adm-board__label">{t.label}</span></span>
              <b className="adm-board__count">{t.count}</b>
              <span className="adm-board__note">{t.urgent ? <span className="vh">Needs you: </span> : null}{t.wait ? <LiveWait minutes={t.wait.minutes} target={t.wait.target} prefix="Oldest " /> : t.note}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
