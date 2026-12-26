import { Act, type Field } from '@/features/admin/Act';
import { Badge, Card, Table, d } from '@/features/admin/ui';

// Holiday greetings (REQ-1406, migration 7769): an email on the day of each holiday, with a small code and points. Sales reads.
type Greeting = {
  code: string; name: string; greeting: string; message: string; is_solemn: boolean; enabled: boolean; next_on: string | null;
  last: { on: string; status: string; audience: number; sent: number } | null;
};
export type Greetings = {
  settings: { enabled: boolean; discount_bps: number; max_discount_cents: number; valid_days: number; points: number | null }; rows: Greeting[];
};

const settingFields = (s: Greetings['settings']): Field[] => [
  { name: 'enabled', label: 'Send a greeting on each holiday', type: 'bool', value: s.enabled },
  { name: 'discount_bps', label: 'Discount off the rental charge', type: 'percent', value: s.discount_bps, required: true, hint: '0 to 20%. A holiday whose promo is running uses that code instead.' },
  { name: 'max_discount_cents', label: 'Most it can take off', type: 'money', value: s.max_discount_cents, required: true },
  { name: 'valid_days', label: 'Days the code works', type: 'number', value: s.valid_days, required: true },
  { name: 'points', label: 'Points for each renter with a profile', type: 'number', value: s.points ?? 0, required: true, hint: '0 to 1,000, once a holiday. They do not count toward a tier.' }
];
const rowFields = (r: Greeting): Field[] => [
  { name: 'greeting', label: 'Greeting (the subject)', value: r.greeting, required: true, wide: true },
  { name: 'message', label: 'Message, after "Hi" and the first name', type: 'textarea', value: r.message, required: true },
  ...(r.next_on ? [{ name: 'next_on', label: 'Next day', type: 'date', value: r.next_on, required: true, hint: 'Move it by 7 days at most, for a day set by the moon.' } as Field] : []),
  { name: 'enabled', label: 'Send this greeting', type: 'bool', value: r.enabled }
];

export function HolidayGreetings({ g, canEdit, refresh }: { g: Greetings; canEdit: boolean; refresh: string[] }) {
  const s = g.settings;
  const offer = [s.discount_bps ? `${s.discount_bps / 100}% off, up to $${s.max_discount_cents / 100}, for ${s.valid_days} days` : '', s.points ? `${s.points} points` : ''].filter(Boolean).join(', plus ');
  return (
    <Card title="Holiday greetings" testId="holiday-greetings" tone={s.enabled ? undefined : 'warn'}
      aside={canEdit ? <Act action="holiday_greeting_settings_save" label="Change the gift" testId="greeting-settings" refresh={refresh} fields={settingFields(s)} /> : undefined}>
      <p className="small muted">{s.enabled ? `Sent on the day. ${offer ? `The gift: ${offer}.` : 'No gift.'}` : 'Switched off: no greeting goes.'}</p>
      <Table<Greeting> order="the next holiday first" testId="greeting-list" rows={g.rows} rowKey={(r) => r.code} empty="No holidays."
        cols={[
          { key: 'name', label: 'Holiday', render: (r) => <span>{r.name}<br /><span className="xs muted">{r.greeting}</span></span> },
          { key: 'next_on', label: 'Next', render: (r) => (r.next_on ? d(r.next_on) : 'No date') },
          { key: 'enabled', label: 'Status', render: (r) => <span><Badge s={r.enabled ? 'published' : 'hidden'}>{r.enabled ? 'On' : 'Off'}</Badge>{r.is_solemn && <><br /><span className="xs muted">Words only</span></>}</span> },
          { key: 'last', label: 'Last sent', render: (r) => (r.last ? <span className="num">{r.last.sent.toLocaleString('en-CA')} of {r.last.audience.toLocaleString('en-CA')}, {d(r.last.on)}</span> : 'Never') },
          ...(canEdit ? [{ key: 'act', label: 'Actions', render: (r: Greeting) => <span className="adm-actions">
            <Act action="holiday_greeting_save" payload={{ code: r.code }} label="Edit" testId={`greeting-edit-${r.code}`} refresh={refresh} fields={rowFields(r)} />
            <Act action="holiday_greeting_test" payload={{ code: r.code }} label="Email me a test" testId={`greeting-test-${r.code}`} refresh={refresh} done="Sent to your own email address." /></span> }] : [])
        ]} />
    </Card>
  );
}
