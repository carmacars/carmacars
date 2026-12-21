import { redirect } from 'next/navigation';
import { movedLeads } from '@/features/sales-leads/model';

export const dynamic = 'force-dynamic';

// REQ-152 (Nov 28): Owners > Leads was All leads with only owner leads: it opens there with the Owner chip (the page checks the function).
export default async function OwnerLeads({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(movedLeads('/staff/sales-leads', await searchParams, 'owner'));
}
