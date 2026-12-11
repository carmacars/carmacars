import { redirect } from 'next/navigation';
import { movedLeads } from '@/features/sales-leads/model';

export const dynamic = 'force-dynamic';

// REQ-152 (Nov 28): Owner and buyer leads showed again what other pages show: the owner, buyer ("Find me this car") and
// enquiry leads are on Leads > All leads; owner applications and their onboarding steps on Owners > Owner pipeline.
export default async function Leads({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  // the staff emails' application links (emails/src/links.mjs va_sales_application) open the owner pipeline, where applications are
  redirect(sp.application ? '/staff/owner-pipeline' : movedLeads('/staff/sales-leads', sp));
}
