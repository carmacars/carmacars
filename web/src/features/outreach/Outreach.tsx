import { Act } from '@/features/admin/Act';
import { Badge, Card, Table, Tabs, Tiles, d } from '@/features/admin/ui';

// Admin > Marketing > Outreach (REQ-1562, migration 8015): a switch for each kind, who was written to, and the words.
type Sample = { subject: string; body: string; organization: string; page: string } | null;
type Kind = { kind: string; label: string; enabled: boolean; stopped_reason: string | null; daily_max: number; subject: string; letter: string; follow_up: string;
  ready: number; sent: number; replied: number; published: number; sample: Sample };
type Story = { slug: string; title: string; pitch: string; article: string; sources: string[]; is_active: boolean };
type Contact = { id: string; kind: string; organization: string; person: string | null; city: string | null; email: string; page_url: string; status: string; reason: string | null;
  sent_at: string | null; replied_at: string | null; published_url: string | null; note: string | null };
export type OutreachData = { address_set: boolean; kinds: Kind[]; stories: Story[]; contacts: Contact[] };

const BASE = '/admin/marketing/outreach';
const refresh = [BASE];
const STATUS: Record<string, [string, string]> = { checking: ['open', 'Page being read'], ready: ['approved', 'Ready'], held: ['closed', 'Held'], sent: ['sent', 'Sent'], replied: ['published', 'Answered'],
  declined: ['closed', 'Said no'], published: ['published', 'Published'], bounced: ['failed', 'Came back'], closed: ['closed', 'Closed'] };
const TABS = [['kinds', 'Kinds'], ['contacts', 'Who'], ['words', 'Words']] as const;
const pre = { whiteSpace: 'pre-line' } as const;

export function Outreach({ d: data, tab: asked }: { d: OutreachData; tab?: string }) {
  const tab = TABS.find(([t]) => t === asked)?.[0] ?? 'kinds';
  const sum = (k: 'ready' | 'sent' | 'replied' | 'published') => data.kinds.reduce((n, x) => n + x[k], 0);
  const kind = (k: string) => data.kinds.find((x) => x.kind === k)?.label ?? k;
  return (<>
    <Tabs label="Outreach" current={`${BASE}?tab=${tab}`} items={TABS.map(([t, l]) => [`${BASE}?tab=${t}`, l])} />
    {tab === 'kinds' && <>
      <Tiles items={[{ k: 'Ready', v: sum('ready') }, { k: 'Sent', v: sum('sent') }, { k: 'Answered', v: sum('replied') }, { k: 'Published', v: sum('published') }]} />
      {data.kinds.map((k) => (
        <Card key={k.kind} title={k.label} testId={`outreach-${k.kind}`} aside={k.enabled
          ? <Act action="outreach_settings_save" payload={{ kind: k.kind, enabled: false }} label="Switch off" testId={`outreach-off-${k.kind}`} refresh={refresh} done="Off. Nothing more is sent." />
          : <Act action="outreach_settings_save" payload={{ kind: k.kind, enabled: true }} label="Switch on" testId={`outreach-on-${k.kind}`} refresh={refresh} done="On. Letters go out on working days."
              fields={[{ name: 'daily_max', label: 'At most this many letters a day', type: 'number', min: 1, max: 20, value: k.daily_max, required: true }]} />}>
          <p><Badge s={k.enabled ? 'published' : k.stopped_reason ? 'failed' : 'closed'}>{k.enabled ? 'On' : k.stopped_reason ? 'Stopped' : 'Off'}</Badge>{' '}
            <span className="small">{k.stopped_reason ?? `${k.ready} ready, ${k.sent} sent, ${k.replied} answered${k.enabled ? `, up to ${k.daily_max} a day` : ''}`}</span></p>
          {k.sample && <details><summary className="small">The letter to {k.sample.organization}</summary>
            <p className="small"><b>{k.sample.subject}</b></p><p className="small" style={pre}>{k.sample.body}</p></details>}
        </Card>))}
    </>}
    {tab === 'contacts' && <Card title="Who we write to" testId="outreach-contacts">
      <Table<Contact> order="the last changed first" testId="outreach-contact-list" rows={data.contacts} rowKey={(r) => r.id} empty="Nobody yet. The Growth agent looks for them on working days."
        cols={[
          { key: 'organization', label: 'Business', render: (r) => <span><a className="link" href={r.page_url} target="_blank" rel="noopener noreferrer nofollow">{r.organization}</a><span className="adm-sub">{[kind(r.kind), r.city, r.email].filter(Boolean).join(', ')}</span></span> },
          { key: 'status', label: 'Status', render: (r) => <span><Badge s={STATUS[r.status]?.[0] ?? 'open'}>{STATUS[r.status]?.[1] ?? r.status}</Badge>{r.reason && <span className="adm-sub">{r.reason}</span>}
            {r.published_url && <span className="adm-sub"><a className="link" href={r.published_url} target="_blank" rel="noopener noreferrer nofollow">Open the article</a></span>}</span> },
          { key: 'sent_at', label: 'Sent', render: (r) => d(r.sent_at) },
          { key: 'act', label: 'Actions', render: (r) => <Act action="outreach_save" payload={{ id: r.id }} label="Record" testId={`outreach-record-${r.id}`} refresh={refresh} done="Recorded."
            fields={[{ name: 'outcome', label: 'What happened', type: 'select', required: true, value: 'note', options: [['published', 'They published it'], ['declined', 'They said no'], ['close', 'Do not write to them'], ['note', 'Only a note']] },
              { name: 'published_url', label: 'Address of the article (https)' }, { name: 'note', label: 'Note', type: 'textarea', value: r.note }]} /> }
        ]} />
    </Card>}
    {tab === 'words' && <>
      {data.kinds.map((k) => (
        <Card key={k.kind} title={`Letter: ${k.label}`} testId={`outreach-letter-${k.kind}`} aside={<Act action="outreach_settings_save" payload={{ kind: k.kind }} label="Edit" testId={`outreach-edit-${k.kind}`} refresh={refresh} done="Saved."
          fields={[{ name: 'subject', label: 'Subject', value: k.subject, required: true, wide: true }, { name: 'letter', label: 'Letter', type: 'textarea', value: k.letter, required: true, wide: true }, { name: 'follow_up', label: 'Follow-up', type: 'textarea', value: k.follow_up, required: true, wide: true }]} />}>
          <details><summary className="small">{k.subject}</summary><p className="small" style={pre}>{k.letter}</p></details>
        </Card>))}
      {data.stories.map((s) => (
        <Card key={s.slug} title={`Article: ${s.title}`} testId={`outreach-story-${s.slug}`} aside={<Act action="outreach_settings_save" payload={{ story: s.slug }} label="Edit" testId={`outreach-story-edit-${s.slug}`} refresh={refresh} done="Saved."
          fields={[{ name: 'title', label: 'Title', value: s.title, required: true, wide: true }, { name: 'pitch', label: 'What it is about', type: 'textarea', value: s.pitch, required: true, wide: true }, { name: 'article', label: 'Article', type: 'textarea', value: s.article, required: true, wide: true }, { name: 'is_active', label: 'Offer it', type: 'bool', value: s.is_active }]} />}>
          <details><summary className="small">{s.pitch}</summary><p className="small" style={pre}>{s.article}</p></details>
        </Card>))}
    </>}
  </>);
}
