import { PhoneWork } from '@/features/phone/Work';
import Link from '@/components/Link';
import { door } from '@/server/door';
import { HomeAddressForm } from './HomeAddressForm';

// The staff member's home address (migration 0059). Read through the staff door; an Admin can still edit it on the staff
// member's Sales page.
export interface HomeAddressState { home_address: string | null; home_postal_code: string | null; missing: boolean; /** 2361: works in Canada (Toronto examples, Canadian pay) */ canada?: boolean }
const WHY = 'We need it before you add a rental or earn a commission: a rental by someone at your own address earns no commission. If you are paid by direct deposit, it goes with your pay to our payment company. Otherwise only Admins see it.';

export async function homeAddressOf(userId: string, portal: 'va' | 'field'): Promise<HomeAddressState> {
  try {
    const r = await door<Partial<HomeAddressState>>(userId, portal === 'va' ? 'va_read' : 'field_read', 'home_address', {});
    return { home_address: r.home_address ?? null, home_postal_code: r.home_postal_code ?? null, missing: !!r.missing, canada: r.canada ?? portal === 'field' };
  } catch { return { home_address: null, home_postal_code: null, missing: false, canada: portal === 'field' }; }
}

/** REQ-1036/1039 (Dec 12): every other page gets one slim line, not the whole form (the card filled the first screen of
 *  every staff page); the form itself is on the profile, and in front of Add a rental and signing. */
export function HomeAddressBanner({ portal }: { portal: 'va' | 'field' }) {
  return (
    <PhoneWork grouped testId="home-address-banner" rows={[{ id: 'home', icon: 'home', title: 'Add your home address', sub: 'Before your first rental', href: portal === 'field' ? '/staff/field/profile#home-t' : '/staff/profile#home-t' }]}>
    <p className="alert alert--warn" role="status" data-testid="home-address-banner" style={{ marginBottom: 'var(--s-4)' }}><span>
      Add your home address before your first rental.{' '}
      <Link prefetch={false} className="link" href={portal === 'field' ? '/staff/field/profile#home-t' : '/staff/profile#home-t'}>Add it</Link></span>
    </p></PhoneWork>
  );
}

/** The profile's section: the address as saved, and the form to change it. */
export function HomeAddressSection({ portal, state }: { portal: 'va' | 'field'; state: HomeAddressState }) {
  return (
    <section className={portal === 'field' ? 'fd-card stack' : 'pt-card stack'} aria-labelledby="home-t" data-testid="home-address-section">
      <h2 className="d4" id="home-t">Home address</h2>
      <p className="small muted">{WHY}</p>
      <HomeAddressForm portal={portal} canada={state.canada} address={state.home_address} postal={state.home_postal_code} button={state.missing ? 'Save my home address' : 'Change my home address'} />
    </section>
  );
}
