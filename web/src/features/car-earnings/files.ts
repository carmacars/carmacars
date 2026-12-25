import 'server-only';
import { agreementPdf } from '@/features/agreement/pdf';
import type { Block } from '@/features/agreement/model';

// The CSV and PDF answers of car earnings (REQ-974): Admin and Finance (/api/staff/car-earnings) and the owner (/owner/earnings/file).
const H = { 'cache-control': 'no-store' };
export function csvFile(body: string, name: string): Response {
  return new Response(body, { headers: { ...H, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}.csv"` } });
}
export async function pdfFile(blocks: Block[], title: string, name: string, footer: string): Promise<Response> {
  const bytes = await agreementPdf(blocks, { title, createdAt: new Date(), brand: true, logo: null, footer });
  return new Response(bytes as unknown as BodyInit, { headers: { ...H, 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${name}.pdf"` } });
}
