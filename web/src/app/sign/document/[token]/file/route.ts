import { signLinkFile } from '@/server/pdf-sign';
import { requestMeta } from '@/server/request';

// REQ-1339: the PDF behind a signer's link; its first opening is kept for the certificate.
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  return signLinkFile((await params).token, await requestMeta());
}
