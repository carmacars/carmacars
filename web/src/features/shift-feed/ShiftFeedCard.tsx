import { door } from '@/server/door';
import { siteUrl } from '@/lib/site';
import { feedUrl, SCOPE_WORDS, type FeedState } from './links';
import { ShiftFeedControls } from './ShiftFeedControls';

// r50 (5050): "Add shifts to Google Calendar". An Admin and Fleet get every field shift, a field staff member their own,
// by a private link the calendar subscribes to. Nothing shows for a person who has no feed.
// REQ-322 (5472): every staff member and Admin has one. On a profile page (primary) only the person's main feed shows:
// all for an Admin and Fleet, mine for the rest.
export async function ShiftFeedCard({ userId, call, className = 'pt-card stack', primary = false }: { userId: string; call: 'admin_read' | 'ops_read' | 'field_read'; className?: string; primary?: boolean }) {
  const s = await door<FeedState>(userId, call, 'shift_feed', {}).catch(() => null);
  if (!s || s.scopes.length === 0) return null;
  const site = siteUrl();
  return (<>
    {(primary ? s.feeds.slice(0, 1) : s.feeds).map((f) => (
      <section key={f.scope} className={className} aria-labelledby={`shift-feed-h-${f.scope}`} data-testid={`shift-feed-${f.scope}`}>
        <h2 className="d4" id={`shift-feed-h-${f.scope}`}>{SCOPE_WORDS[f.scope].title}</h2>
        <p className="small">{SCOPE_WORDS[f.scope].lead} New and changed events arrive by themselves. Each shift or interview you are in also comes once as a calendar invite by email, and again only if its time changes.</p>
        <ShiftFeedControls scope={f.scope} url={f.token ? feedUrl(site, f.token) : null} site={site} />
        <p className="small muted">Google and Outlook refresh a subscribed calendar on their own schedule, every few hours, so a change can take that long to show.</p>
      </section>
    ))}
  </>);
}
