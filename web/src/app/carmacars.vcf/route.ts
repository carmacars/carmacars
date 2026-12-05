import { rpc } from '@/lib/db/repo';
import { contactCardVcf } from '@/features/phone/contact-card';

// REQ-549: the CarmaCars contact card, linked from the first text to a lead or a renter. Public (the number is the public
// CarmaCars number of Site settings); cached for an hour.
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const s = (await rpc('site_settings_public', {} as never, { role: 'anon' }).catch(() => null)) as unknown as { phone?: string | null } | null;
  const vcf = contactCardVcf(s?.phone);
  if (!vcf) return new Response('Not available', { status: 404 });
  return new Response(vcf, { headers: { 'content-type': 'text/vcard; charset=utf-8', 'content-disposition': 'inline; filename="CarmaCars.vcf"', 'cache-control': 'public, max-age=3600' } });
}
