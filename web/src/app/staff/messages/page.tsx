import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { PageHead } from '@/features/admin/ui';
import { AutoReplies } from '@/features/auto-reply/AutoReplies';
import { Messenger } from '@/features/messenger/Messenger';
import { requireStaff, rolesOf } from '@/server/door';
import { currentUser } from '@/server/portal/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Messages', path: '/staff/messages', noindex: true, description: 'Every conversation that is yours: renters, owners, leads, live chats and staff chats.' });

// REQ-981, REQ-982 (Mahad doc 2 edit 30): Messages for every staff role. One list of conversations (renters, owners, leads,
// numbers we do not know yet, live chats, team and direct staff chats) beside the open chat. The database shows each
// person only the conversations that are theirs (app.msg_can: customer service all, Sales their leads and bookings,
// Field the bookings of their jobs). It replaced the Inbox (REQ-698) and Renter messages pages (REQ-983: merge pages).
export default async function StaffMessages({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await currentUser();
  if (!me) redirect('/sign-in?next=%2Fstaff%2Fmessages');
  const roles = await rolesOf(me.id);
  if (!roles.va && !roles.field) redirect('/staff/no-access');
  await requireStaff(roles.va ? 'va' : 'field', '/staff/messages');
  const sp = await searchParams;
  const cs = !!roles.va && (roles.va === 'cs' || (roles.va_functions ?? []).includes('cs'));
  return (
    <>
      <PageHead title="Messages" purpose="Every conversation that is yours, newest first. Open one to read it and reply; the reply goes back the way the person wrote." />
      <Messenger side="staff" base="/staff" initialKey={sp.c ?? null} initialQ={(sp.q ?? '').slice(0, 80)} initialNew={sp.new === '1'} field={!roles.va} />
      {/* REQ-524: the staff playbook line for a call on WhatsApp (the site also answers it by itself) */}
      {roles.va ? <p className="pt-note small" data-testid="whatsapp-call-playbook">If somebody calls us on WhatsApp, tell them to call us back on the regular phone line. The site sends that reply by itself when the call comes in; if it did not, send it by hand.</p> : null}
      {/* r36 (2110): the FAQ questions answered by themselves (texts, email, WhatsApp, Messenger, Instagram) and those left for a person */}
      {cs ? <section className="stack" aria-labelledby="auto-replies-h"><h2 className="d4" id="auto-replies-h">Automatic answers</h2><AutoReplies /></section> : null}
    </>
  );
}
