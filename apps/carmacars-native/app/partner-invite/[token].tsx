import { sentence } from '@/logic/words';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { when } from '@/logic/format';
import { Busy, Failed, P, Screen, Small } from '@/ui/kit';
import { InviteClaim } from '@/ui/partner';

// The partner invite link (web app/partner-invite/[token]/page.tsx, REQ-989): one use, it expires. Public: the token is the key.
type Peek = { ok: true; business_name: string | null; email: string | null; expires_at: string } | { ok: false; reason: 'unknown' | 'used' | 'revoked' | 'expired' };
const WHY: Record<string, string> = {
  unknown: 'This link is not a CarmaCars partner invite. Check you copied all of it.',
  used: 'This link was already used. Sign in instead, or ask us for a new link.',
  revoked: 'This link was cancelled. Ask us for a new link.',
  expired: 'This link has expired. Ask us for a new link.'
};

export default function PartnerInvite() {
  const { token = '' } = useLocalSearchParams<{ token?: string }>();
  const { api } = useApp();
  const q = useLoad<Peek>(`partner-invite:${token}`, () => (api.call as unknown as (id: string, o: unknown) => Promise<{ ok: true; data: Peek } | { ok: false; code: string; message: string }>)('link.partnerInvite', { params: { token } }));
  if (q.loading) return <Busy label="Opening your invite" />;
  if (!q.data) return <Failed message={q.error ?? 'This page could not be loaded.'} onRetry={q.reload} />;
  const p = q.data;
  return (
    <Screen testID="partner-invite">
      <Stack.Screen options={{ title: 'Partner invite' }} />
      {p.ok ? <>
        <P>{`Register ${p.business_name ?? 'your company'} as a CarmaCars partner. This link works once, until ${sentence(when(p.expires_at))}`}</P>
        <InviteClaim token={token} business={p.business_name} email={p.email} />
      </> : <Small testID="partner-invite-bad">{WHY[p.reason]}</Small>}
    </Screen>
  );
}
