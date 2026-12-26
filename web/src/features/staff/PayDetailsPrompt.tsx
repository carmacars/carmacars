import Link from '@/components/Link';
import { door } from '@/server/door';
import { Card } from '@/features/admin/ui';
import { PhoneWork } from '@/features/phone/Work';
import { homeAddressOf } from '@/features/staff/HomeAddress';
import { needsBankAccount, type PayDetailsView } from '@/features/staff/pay-details';

// REQ-1080 (the owner Dec 12: "make them upload their bank details"): on the portal home, until a staff member in Canada has a
// Canadian bank account on file, one card asks for it. Their pay waits for it and goes out by itself once it is saved.
export async function PayDetailsPrompt({ userId, portal }: { userId: string; portal: 'va' | 'field' }) {
  const [view, home] = await Promise.all([
    door<PayDetailsView>(userId, portal === 'va' ? 'va_read' : 'field_read', 'my_pay_details').catch(() => null),
    portal === 'va' ? homeAddressOf(userId, 'va').catch(() => null) : Promise.resolve({ canada: true })]);
  if (!needsBankAccount(view, portal === 'field' || !!home?.canada)) return null;
  const what = view?.current?.incomplete ? 'Finish your bank account' : 'Add your bank account';
  return (
    <PhoneWork grouped testId="pay-details-prompt" rows={[{ id: 'pay', icon: 'wallet', urgent: true, title: what, href: portal === 'va' ? '/staff/profile#pay' : '/staff/field/pay#pay', sub: view?.current?.incomplete ? 'It has no institution or transit number, so your pay is waiting.' : 'Your pay goes to it by itself every month.' }]}>
    <Card title={view?.current?.incomplete ? 'Finish your bank account' : 'Add your bank account'} testId="pay-details-prompt" tone="warn">
      <p className="small">{view?.current?.incomplete ? 'It has no institution or transit number, so your pay is waiting.' : 'Your pay goes to it by itself every month.'}</p>
      <p><Link prefetch={false} className="btn btn--primary btn--sm" href={portal === 'va' ? '/staff/profile#pay' : '/staff/field/pay#pay'} data-testid="pay-details-prompt-go">Add bank account</Link></p>
    </Card></PhoneWork>
  );
}
