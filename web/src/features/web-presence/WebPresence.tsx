import { Act } from '@/features/admin/Act';
import { Badge, Card, Table, d } from '@/features/admin/ui';

// Backlinks and web presence (REQ-665, migration 5825): Admin > Marketing > Web presence and Sales > Marketing > Web presence.
// The weekly job writes the work list and its run; people record each outcome here. Steps that need the owner's own
// accounts are marked and go on his To do.
export type PresenceTarget = { id: string; name: string; kind: 'profile' | 'directory' | 'backlink'; url: string | null; steps: string; owner_step: boolean;
  status: 'todo' | 'owner' | 'live' | 'declined'; live_url: string | null; live_at: string | null; updated_at: string };
export type PresenceWeek = { week_of: string; ran_at: string; open: number; owner: number; live: number; links: Array<{ name: string; url: string; at: string }> };
export type PresenceData = { targets: PresenceTarget[]; weeks: PresenceWeek[] };

const KIND: Record<PresenceTarget['kind'], string> = { profile: 'Profile', directory: 'Directory', backlink: 'Backlink' };
const STATUS: Record<PresenceTarget['status'], [string, string]> = { live: ['published', 'Live'], todo: ['open', 'To do'], owner: ['needs_review', 'Needs the owner'], declined: ['closed', 'Declined'] };

export function WebPresence({ d: data, refresh }: { d: PresenceData; refresh: string[] }) {
  const live = data.targets.filter((x) => x.status === 'live').length;
  return (<>
    <Card title="Work list" testId="presence-targets" aside={<Act action="web_presence_save" label="Add a site" testId="presence-add" refresh={refresh} done="Added to the work list."
      fields={[{ name: 'name', label: 'Site or business', required: true }, { name: 'kind', label: 'Kind', type: 'select', value: 'directory', options: [['directory', 'Directory'], ['profile', 'Profile'], ['backlink', 'Backlink']] },
        { name: 'url', label: 'Where to do it (https)' }, { name: 'steps', label: 'Steps', type: 'textarea', required: true }, { name: 'owner_step', label: 'Needs the owner\'s own account', type: 'bool', value: false }]} />}>
      <p className="small muted">{live} of {data.targets.length} live. Every Monday the job adds a backlink ask for each active partner, logs the week&apos;s list and puts the steps that need the owner&apos;s accounts on his To do. Record each outcome here: the log below counts the links made each week.</p>
      <Table<PresenceTarget> testId="presence-list" rows={data.targets} rowKey={(r) => r.id} sort={false} empty="Nothing on the list yet."
        cols={[
          { key: 'name', label: 'Site', render: (r) => <span>{r.url ? <a className="link" href={r.url} target="_blank" rel="noopener nofollow">{r.name}</a> : r.name}<br /><span className="xs muted">{[new RegExp(`\\b${r.kind}$`, 'i').test(r.name) ? '' : KIND[r.kind], r.owner_step ? 'needs the owner\'s account' : ''].filter(Boolean).join(', ').replace(/^n/, 'N')}</span></span> },
          { key: 'steps', label: 'Steps', render: (r) => <span className="small">{r.steps}</span> },
          { key: 'status', label: 'Status', render: (r) => <span><Badge s={STATUS[r.status][0]}>{STATUS[r.status][1]}</Badge>{r.live_url && <><br /><a className="link xs" href={r.live_url} target="_blank" rel="noopener nofollow">The live page</a></>}</span> },
          { key: 'act', label: 'Actions', render: (r) => <Act action="web_presence_save" payload={{ id: r.id }} label="Record" testId={`presence-record-${r.id}`} refresh={refresh} done="Recorded in this week's log."
            fields={[{ name: 'outcome', label: 'What happened', type: 'select', required: true, value: r.status === 'live' ? 'live' : 'not_live',
              options: [['live', 'Live: the link or profile is up'], ['not_live', 'Not live yet'], ['owner', 'Needs the owner'], ['declined', 'Declined']] },
              { name: 'live_url', label: 'The page with the link or the profile (https)', value: r.live_url }, { name: 'note', label: 'Note', type: 'textarea' }]} /> }
        ]} />
    </Card>
    <Card title="Weekly log" testId="presence-weeks">
      <Table<PresenceWeek> testId="presence-week-list" rows={data.weeks} rowKey={(r) => r.week_of} sort={false} empty="The job runs every Monday; its first week shows here."
        cols={[
          { key: 'week_of', label: 'Week of', render: (r) => d(r.week_of) },
          { key: 'links', label: 'Links made', render: (r) => (r.links.length ? <span><span className="num">{r.links.length}</span>: {r.links.map((l, i) => <span key={l.url + i}>{i ? ', ' : ''}<a className="link" href={l.url} target="_blank" rel="noopener nofollow">{l.name}</a></span>)}</span> : <span className="num">0</span>) },
          { key: 'open', label: 'Open', render: (r) => <span className="num">{r.open}</span> },
          { key: 'owner', label: 'Need the owner', render: (r) => <span className="num">{r.owner}</span> },
          { key: 'live', label: 'Live in all', render: (r) => <span className="num">{r.live}</span> }
        ]} />
    </Card>
  </>);
}
