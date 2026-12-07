import { Act } from '@/features/admin/Act';
import { Card, Table, d } from '@/features/admin/ui';

// REQ-340 (5843): one email or text to many owner recruitment leads. Each message still goes through the consent log of
// 0167: a lead without consent, withdrawn, unsubscribed or marked do not contact is held back, with the reason. The form
// carries a campaign id drawn with the page, so a second press of the same form is refused (5843).
export interface CampaignPreview { enabled: boolean; channel: 'email' | 'text'; leads: number; allowed: number; held: Record<string, number> }
export interface CampaignRow { id: string; channel: 'email' | 'text'; subject: string | null; body: string; lead_status: string; sent: number; held: number; held_reasons: Record<string, number>; sent_by: string | null; created_at: string }

const reasons = (h: Record<string, number>) => Object.entries(h).map(([r, n]) => `${r}: ${n}`).join('; ');

export function RecruitCampaigns({ email, text, rows }: { email: CampaignPreview; text: CampaignPreview; rows: CampaignRow[] }) {
  const why = !email.enabled ? 'Recruitment messages are off in Program settings until the lawyer confirms.' : email.allowed + text.allowed === 0 ? 'No open lead has consent in the log yet. Phone them first and record their yes.' : undefined;
  return (
    <Card title="Campaigns" testId="rc-campaigns">
      <p className="small muted">One message to every open lead the consent log allows. Now: email to <b className="num">{email.allowed}</b> of {email.leads} open leads{Object.keys(email.held).length ? ` (held back: ${reasons(email.held)})` : ''}; text to <b className="num">{text.allowed}</b>{Object.keys(text.held).length ? ` (held back: ${reasons(text.held)})` : ''}.</p>
      <div><Act action="recruit_campaign_send" payload={{ id: crypto.randomUUID() }} label="Send a campaign" submitLabel="Send to the leads with consent" variant="ghost" testId="rc-campaign-send" refresh={['/admin/marketing/recruit']}
        disabled={!!why} disabledWhy={why} confirm="Send this message to every open lead the consent log allows? It cannot be taken back."
        fields={[{ name: 'channel', label: 'Send by', type: 'select', required: true, options: [['email', 'Email'], ['text', 'Text']], value: 'email' },
          { name: 'lead_status', label: 'To the leads', type: 'select', options: [['open', 'Open'], ['new', 'New'], ['contacted', 'Contacted'], ['qualified', 'Interested']], value: 'open' },
          { name: 'subject', label: 'Subject (email)', type: 'text', wide: true },
          { name: 'body', label: 'Message: name CarmaCars; the unsubscribe and STOP are added', type: 'textarea', required: true, wide: true }]}
        done="Sent where the consent log allows. The counts are below." /></div>
      <Table<CampaignRow & Record<string, unknown>> rows={rows as Array<CampaignRow & Record<string, unknown>>} rowKey={(r) => r.id} testId="rc-campaign-log"
        empty="No campaign sent yet. Each campaign shows here with how many went and why the others were held back."
        cols={[{ key: 'created_at', label: 'Sent', render: (r) => d(r.created_at) }, { key: 'channel', label: 'By', render: (r) => (r.channel === 'email' ? 'Email' : 'Text') },
          { key: 'subject', label: 'Message', className: 'wrap', render: (r) => r.subject ?? r.body.slice(0, 80) },
          { key: 'sent', label: 'Went', num: true }, { key: 'held', label: 'Held back', num: true },
          { key: 'held_reasons', label: 'Why held back', className: 'wrap', render: (r) => reasons(r.held_reasons) }, { key: 'sent_by', label: 'By whom' }]} />
    </Card>
  );
}
