import { NextResponse } from 'next/server';
import { assertAdmin } from '@/server/admin/data';
import { adminRead } from '@/server/admin/api';
import type { InsurerDesk } from '@/features/caller/desk';
import { quoContactsCsv } from '@/features/insurers/rates';

// Every insurance company and adjuster as the contacts file Quo imports (REQ-1326), Admin only: contacts the site adds itself stay
// hidden in the Quo app until their number has a conversation.
export const dynamic = 'force-dynamic';
export async function GET() {
  let admin;
  try { admin = await assertAdmin(); } catch { return new NextResponse('Not permitted', { status: 403 }); }
  const desk = await adminRead<InsurerDesk>(admin.id, 'insurer_desk');
  return new NextResponse(quoContactsCsv(desk.insurers), {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="carmacars-insurers-quo-contacts.csv"', 'cache-control': 'no-store' }
  });
}
