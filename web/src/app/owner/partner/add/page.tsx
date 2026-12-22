import { redirect } from 'next/navigation';
import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { Back } from '@/features/portal/Blocks';
import { requireOwner } from '@/server/owner/data';
import { viewAs } from '@/server/view-as';
import { PARTNER_PORTAL } from '@/features/partner-portal/rules';
import { CarAddForm, CsvImportForm } from '@/features/partner-portal/PartnerForms';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Add cars', path: '/owner/partner/add', noindex: true, description: 'Add a car or a spreadsheet of cars to your partner desk.' });

// REQ-989 (6433): the minimal listing. The partner gives the plate or VIN, the year, make, model and its price; staff fill in the
// rest (trim, class, photos, listing) on the To do the database raises.
export default async function PartnerAddPage() {
  const { home } = await requireOwner('/owner/partner/add');
  if (home.kind !== 'partner') redirect('/owner');
  const viewing = !!(await viewAs());
  return (
    <>
      <Back href="/owner/partner">Partner desk</Back>
      <ChromePageHeader title={PARTNER_PORTAL.addCar} purpose={PARTNER_PORTAL.addLead} testId="partner-add" />
      {viewing ? <p className="small muted">Read only while you view as this partner.</p> : <div className="stack-lg" style={{ maxWidth: '48rem' }}>
        <section className="pt-card stack"><h2 className="d4">One car</h2><CarAddForm /></section>
        <section className="pt-card stack"><h2 className="d4">A spreadsheet of cars</h2><CsvImportForm /></section>
      </div>}
    </>
  );
}
