import { signFile } from '@/server/pdf-sign';

// REQ-1339: the PDF as sent (source) or its signed copy (signed), for whoever may see the document (checked in the database).
export const dynamic = 'force-dynamic';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; file: string }> }) {
  const p = await params;
  return signFile('owner', p.id, p.file);
}
