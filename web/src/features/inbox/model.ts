// The central inbox (REQ-698, migration 5692): the rows the database already filtered for the person's role.
export interface InboxRow { key: string; source: 'message' | 'phone' | 'chat' | 'lead' | 'social'; channel: string; who: string; preview: string; at: string; href: string; ref: string | null; state: string | null }
export interface InboxData { scope: 'all' | 'sales' | 'field'; rows: InboxRow[] }

export const SCOPE_WORDS: Record<InboxData['scope'], string> = {
  all: 'Everything that came in: renter messages, texts, live chats, leads and questions left for a person.',
  sales: 'Your leads: the ones you claimed and the open ones nobody has claimed yet, with their chats and texts.',
  field: 'Messages, texts and chats about the bookings of the jobs assigned to you.'
};
const CHANNEL: Record<string, string> = { email: 'Email', sms: 'Text', whatsapp: 'WhatsApp', portal: 'Portal', chat: 'Live chat', form: 'Form', messenger: 'Messenger', instagram: 'Instagram' };
export const channelWord = (c: string) => CHANNEL[c] ?? c;

/** Where a row opens: the staff pages for a staff person, the Admin pages for an Admin; none for field work (no office pages). */
export function inboxHref(r: InboxRow, base: '/admin' | '/staff', scope: InboxData['scope']): string | null {
  if (scope === 'field') return null;
  if (base === '/staff') return r.href;
  return r.href.startsWith('/staff/messages') ? '/admin/chat' : r.href.replace(/^\/staff\//, '/admin/');
}
