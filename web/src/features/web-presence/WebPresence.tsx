import type { ReactNode } from 'react';
import { Act } from '@/features/admin/Act';
import { Badge, Card, Table, Tabs, Tiles, d } from '@/features/admin/ui';
import { CopyText } from '@/features/ads/CopyText';

// Business listings, posts and links (REQ-665, migration 5825; REQ-1331, REQ-1332, REQ-1334, migrations 7545 and 7546): Marketing >
// Web presence for Admin and Sales. One list of every site, the words each gets, a weekly check of each and a monthly report.
type Kind = 'profile' | 'directory' | 'backlink';
type Status = 'todo' | 'owner' | 'live' | 'declined';
type Check = 'same' | 'differs' | 'no_link' | 'gone';
export type PresenceTarget = { id: string; name: string; kind: Kind; url: string | null; steps: string; owner_step: boolean; status: Status; live_url: string | null; live_at: string | null; updated_at: string;
  check: Check | null; checked_at: string | null; check_note: string | null; due: boolean };
export type PresenceWeek = { week_of: string; ran_at: string; open: number; owner: number; live: number; links: Array<{ name: string; url: string; at: string }> };
export type PresenceMonth = { month: string; made: Array<{ name: string; kind: string; url: string | null }>; lost: string[]; live: number; posts: number; site_count: number; sites: Array<[string, number]>; image_impressions: number | null; image_clicks: number | null };
export type PresencePhrase = { no: number; phrase: string; live: number; posts: number; position: number | null; impressions: number | null; named: { chatgpt?: boolean; google?: boolean } };
export type PresencePost = { id: string; name: string; phrase: string; no: number; channel: 'linkedin' | 'gamma' | 'reddit'; url: string; steps: string; body: string; status: Status; live_url: string | null };
export type PresenceData = { details: Array<[string, string | null]>; targets: PresenceTarget[]; weeks: PresenceWeek[]; months: PresenceMonth[]; phrases: PresencePhrase[]; posts?: PresencePost[] };

const KIND: Record<Kind, string> = { profile: 'Profile', directory: 'Directory', backlink: 'Backlink' };
const STATUS: Record<Status, [string, string]> = { live: ['published', 'Live'], todo: ['open', 'To do'], owner: ['needs_review', 'Needs the owner'], declined: ['closed', 'Not for us'] };
const CHECK: Record<Check, [string, string]> = { same: ['done', 'Details match'], differs: ['failed', 'Details differ'], no_link: ['failed', 'Our link is gone'], gone: ['failed', 'Page is gone'] };
const TABS = ['listings', 'text', 'posts', 'links', 'report'] as const;
type Tab = (typeof TABS)[number];
const TAB: Record<Tab, string> = { listings: 'Listings', text: 'Text to paste', posts: 'Posts', links: 'Links', report: 'Report' };

const OutLink = ({ href, children }: { href: string; children: string }) => <a className="link" href={href} target="_blank" rel="noopener nofollow">{children}</a>;
const month = (m: string) => new Date(`${m}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const named = (v: boolean | undefined) => (v === undefined ? 'Not asked' : v ? 'Yes' : 'No');

function RecordOutcome({ t, refresh, post = false }: { t: { id: string; status: Status; live_url: string | null }; refresh: string[]; post?: boolean }) {
  const live = t.status === 'live';
  return <Act action="web_presence_save" payload={{ id: t.id }} label="Record" testId={`presence-record-${t.id}`} refresh={refresh} done="Recorded."
    fields={[{ name: 'outcome', label: 'What happened', type: 'select', required: true, value: live && !post ? 'same' : 'live',
      options: [...(live && !post ? [['same', 'Checked: the details match'], ['differs', 'Checked: the details differ'], ['no_link', 'Checked: our link is gone'], ['gone', 'Checked: the page is gone']] as Array<[string, string]> : []),
        ['live', live ? 'Live at a new address' : 'Live: it is up'], ['not_live', 'Not live yet'], ['owner', 'Needs the owner'], ['declined', 'Not for us']] },
      { name: 'live_url', label: 'Its address (https)', value: t.live_url }, { name: 'note', label: 'Note', type: 'textarea' }]} />;
}

function Sites({ rows, title, refresh, testId, aside }: { rows: PresenceTarget[]; title: string; refresh: string[]; testId: string; aside?: ReactNode }) {
  return (
    <Card title={title} testId={testId} aside={aside}>
      <Table<PresenceTarget> order="places in the order to do them" testId={`${testId}-list`} rows={rows} rowKey={(r) => r.id} empty="Nothing on the list yet."
        cols={[
          { key: 'name', label: 'Site', render: (r) => <span>{r.url ? <OutLink href={r.url}>{r.name}</OutLink> : r.name}<br /><span className="xs muted">{KIND[r.kind]}{r.owner_step && r.status !== 'live' ? ', needs the owner\'s account' : ''}</span></span> },
          { key: 'status', label: 'Status', render: (r) => <span><Badge s={STATUS[r.status][0]}>{STATUS[r.status][1]}</Badge>{r.live_url && <><br /><a className="link xs" href={r.live_url} target="_blank" rel="noopener nofollow">Open it</a></>}</span> },
          { key: 'check', label: 'Weekly check', render: (r) => (r.status !== 'live' ? <span className="xs muted">{r.status === 'declined' ? 'Not needed' : 'When it is live'}</span> : <span>{r.check ? <Badge s={CHECK[r.check][0]}>{CHECK[r.check][1]}</Badge> : <Badge s="open">Not checked yet</Badge>}{r.checked_at && <><br /><span className="xs muted">{d(r.checked_at)}{r.check_note ? `: ${r.check_note}` : ''}</span></>}</span>) },
          { key: 'steps', label: 'How', className: 'wrap', render: (r) => <span className="small">{r.steps}</span> },
          { key: 'act', label: 'Actions', render: (r) => <RecordOutcome t={r} refresh={refresh} /> }
        ]} />
    </Card>
  );
}

export function WebPresence({ d: data, refresh, base, tab: asked, phrase }: { d: PresenceData; refresh: string[]; base: string; tab?: string; phrase?: string }) {
  const tab: Tab = TABS.find((t) => t === asked) ?? 'listings';
  const href = (t: Tab) => `${base}?tab=${t}`; // the staff page opens on Links, so no tab is left out of its address
  const listings = data.targets.filter((x) => x.kind !== 'backlink'), links = data.targets.filter((x) => x.kind === 'backlink');
  const live = data.targets.filter((x) => x.status === 'live');
  const add = <Act action="web_presence_save" label="Add a site" testId="presence-add" refresh={refresh} done="Added to the list."
    fields={[{ name: 'name', label: 'Site or business', required: true }, { name: 'kind', label: 'Kind', type: 'select', value: tab === 'links' ? 'backlink' : 'directory', options: [['directory', 'Directory'], ['profile', 'Profile'], ['backlink', 'Backlink']] },
      { name: 'url', label: 'Where to do it (https)' }, { name: 'steps', label: 'Steps', type: 'textarea', required: true }, { name: 'owner_step', label: 'Needs the owner\'s own account', type: 'bool', value: false }]} />;
  const post = phrase ? data.posts : undefined;
  return (<>
    <Tabs current={href(tab)} label="Web presence" items={TABS.map((t) => [href(t), TAB[t]])} />
    {tab === 'listings' && <>
      <Tiles items={[{ k: 'Listings live', v: `${listings.filter((x) => x.status === 'live').length} of ${listings.filter((x) => x.status !== 'declined').length}` },
        { k: 'Details match', v: live.filter((x) => x.check === 'same').length }, { k: 'To fix', v: live.filter((x) => x.check && x.check !== 'same').length, warn: live.some((x) => x.check && x.check !== 'same') },
        { k: 'To check this week', v: live.filter((x) => x.due).length }]} />
      <Sites rows={listings} title="Business listings" testId="presence-targets" refresh={refresh} aside={add} />
    </>}
    {tab === 'text' && <Card title="The same words on every site" testId="presence-text">
      {data.details.map(([k, v]) => (v ? <CopyText key={k} label={k} value={v} rows={k === 'Description' ? 6 : k === 'First post' ? 3 : 1} testId={`presence-copy-${k.toLowerCase()}`} />
        : <p key={k} className="small"><b>{k}:</b> not set in Site settings</p>))}
    </Card>}
    {tab === 'posts' && (post?.length ? <>
      <p className="small"><a className="link" href={href('posts')}>All searches</a></p>
      {post.map((p) => (
        <Card key={p.id} title={p.name} testId={`presence-post-${p.channel}`} aside={<RecordOutcome post t={p} refresh={refresh} />}>
          <p><Badge s={STATUS[p.status][0]}>{STATUS[p.status][1]}</Badge> {p.live_url ? <OutLink href={p.live_url}>Open it</OutLink> : <OutLink href={p.url}>Where to post it</OutLink>}</p>
          <p className="small muted">{p.steps}</p>
          <CopyText label="Text" value={p.body} rows={12} testId={`presence-post-text-${p.channel}`} />
        </Card>))}
    </> : <Card title="20 searches renters type" testId="presence-phrases">
      <Table<PresencePhrase> order="the searches by their number" testId="presence-phrase-list" rows={data.phrases} rowKey={(r) => String(r.no)} empty="No posts yet."
        cols={[
          { key: 'phrase', label: 'Search', render: (r) => <a className="link" href={`${base}?tab=posts&phrase=${r.no}`} data-testid={`presence-phrase-${r.no}`}>{r.phrase}</a> },
          { key: 'live', label: 'Posts live', render: (r) => <span className="num">{r.live} of {r.posts}</span> },
          { key: 'position', label: 'Google position', render: (r) => (r.position == null ? <span className="muted">Not shown</span> : <span className="num">{r.position}</span>) },
          { key: 'chatgpt', label: 'ChatGPT names us', render: (r) => named(r.named.chatgpt) },
          { key: 'google', label: 'Google AI names us', render: (r) => named(r.named.google) }
        ]} />
    </Card>)}
    {tab === 'links' && <>
      <Sites rows={links} title="Links to ask for" testId="presence-links" refresh={refresh} aside={add} />
      <Card title="Weekly log" testId="presence-weeks">
        <Table<PresenceWeek> list="presence-weeks" testId="presence-week-list" rows={data.weeks} rowKey={(r) => r.week_of} empty="The first week shows here on Monday."
          cols={[
            { key: 'week_of', label: 'Week of', render: (r) => d(r.week_of) },
            { key: 'links', label: 'Made', render: (r) => (r.links.length ? <span><span className="num">{r.links.length}</span>: {r.links.map((l, i) => <span key={l.url + i}>{i ? ', ' : ''}<OutLink href={l.url}>{l.name}</OutLink></span>)}</span> : <span className="num">0</span>) },
            { key: 'open', label: 'Open', render: (r) => <span className="num">{r.open}</span> },
            { key: 'live', label: 'Live in all', render: (r) => <span className="num">{r.live}</span> }
          ]} />
      </Card>
    </>}
    {tab === 'report' && <Card title="Every month" testId="presence-months">
      <Table<PresenceMonth> order="the newest month first" testId="presence-month-list" rows={data.months} rowKey={(r) => r.month} empty="The first report comes on the 1st."
        cols={[
          { key: 'month', label: 'Month', render: (r) => month(r.month) },
          { key: 'made', label: 'Links made', render: (r) => <span><span className="num">{r.made.length}</span>{r.made.length > 0 && <>: {r.made.map((l) => l.name).join(', ')}</>}</span> },
          { key: 'lost', label: 'Lost', render: (r) => <span><span className="num">{r.lost.length}</span>{r.lost.length > 0 && <>: {r.lost.join(', ')}</>}</span> },
          { key: 'live', label: 'Live', render: (r) => <span className="num">{r.live}</span> },
          { key: 'sites', label: 'Sites that sent visitors', render: (r) => <span><span className="num">{r.site_count}</span>{r.sites.length > 0 && <>: {r.sites.map(([h, n]) => `${h} (${n})`).join(', ')}</>}</span> },
          { key: 'images', label: 'Google Images', render: (r) => (r.image_impressions == null ? '' : <span className="num">{r.image_impressions} seen, {r.image_clicks ?? 0} clicks</span>) }
        ]} />
    </Card>}
  </>);
}
