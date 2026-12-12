// The live build's id (lib/new-version.ts): a page of an older build compares its own with this one.
export const dynamic = 'force-dynamic';
export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BUILD ?? '' }, { headers: { 'Cache-Control': 'no-store' } });
}
