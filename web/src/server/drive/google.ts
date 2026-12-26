import 'server-only';
import { siteUrl } from '@/lib/site';
import { googleKeys } from '@/server/reviews/google';
import { DRIVE_ACCOUNT, DRIVE_SCOPE, driveGrant } from '@/features/self-heal/drive';

// REQ-1410 (7780): Admin > Self-healing, "Connect Google Drive". OAuth with the site's Google client (the reviews client), the
// drive.file scope and nothing already granted to other connections. The website only stores the connection: the copy is
// made on the server every night (infra/vps/bin/drive-backup). No token is ever logged.
const driveCallbackUrl = () => `${siteUrl()}/api/google/drive/callback`;

export function driveConsentUrl(state: string): string | null {
  const k = googleKeys();
  if (!k) return null;
  const q = new URLSearchParams({ client_id: k.id, redirect_uri: driveCallbackUrl(), response_type: 'code', scope: `openid email ${DRIVE_SCOPE}`,
    access_type: 'offline', prompt: 'consent', login_hint: DRIVE_ACCOUNT, state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function driveExchange(code: string) {
  const k = googleKeys();
  if (!k) throw new Error('The Google app keys are not set');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ code, client_id: k.id, client_secret: k.secret, redirect_uri: driveCallbackUrl(), grant_type: 'authorization_code' }) });
  const d = (await r.json().catch(() => ({}))) as Parameters<typeof driveGrant>[0] & { error?: string };
  if (!r.ok) throw new Error(`Google refused the code (${d.error ?? r.status})`);
  return driveGrant(d);
}
