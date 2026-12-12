// Mirrors web/src/features/owner-billing/SetupEmail.tsx (SetupEmail).
import { View } from 'react-native';
import { Button, Notice, Small } from '@/ui/kit';
import { space } from '@/theme';
import type { ClientComp } from '../types';
import { ask, Problem, useAct } from './lib';

// A car staff entered: the owner's set-up email, sent at approval; here sent again on request.
export const SetupEmail: ClientComp<{ applicationId: string; sentAt: string | null }> = ({ p, ctx }) => {
  const a = useAct<{ note: string }>();
  return (
    <View testID="setup-email" style={{ gap: space.sm }}>
      <Small>{p.sentAt ? `The set-up email went on ${new Date(p.sentAt).toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' })}.` : 'The set-up email has not gone yet (it could not be sent, or the owner was added to sign on paper before November 2026).'}</Small>
      <Button variant="outline" label={p.sentAt ? 'Send the set-up email again' : 'Send the set-up email'} disabled={a.pending} testID="setup-email-send"
        onPress={async () => { if (await ask('Email the owner to review and sign?', '', 'Send')) void a.fn('sendSetupEmail', { applicationId: p.applicationId }, (r) => { if (r.ok) ctx.reload(); }); }} />
      <Problem res={a.res} />
      {a.res?.ok ? <Notice tone="ok">{a.res.data.note}</Notice> : null}
    </View>
  );
};
