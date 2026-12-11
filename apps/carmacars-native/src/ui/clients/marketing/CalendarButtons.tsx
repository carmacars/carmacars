// Mirrors web/src/features/social/CalendarButtons.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { useAct } from '../act';
import { color } from '@/theme';
import type { ClientComp } from '../types';
import { Button, Row, Small } from '@/ui/kit';

// The content calendar's two buttons that write (release 48, 3263): a month now, and one post again. Each shows it is
// working until the page has the new words; a refusal is shown as written.
export const WriteMonth: ClientComp<{ month: string; label: string; primary?: boolean }> = ({ p, ctx }) => {
  const act = useAct();
  const [pending, setPending] = useState(false);
  const [res, setRes] = useState<{ ok: true; added: number } | { ok: false; message: string } | null>(null);
  const go = async () => {
    setPending(true);
    const r = await act<{ added: number }>('fn', 'marketing.writeCalendarMonth', { month: p.month });
    setPending(false);
    setRes(r.ok ? { ok: true, added: r.data.added } : { ok: false, message: r.message });
    if (r.ok) ctx.reload();
  };
  return (
    <Row style={{ flexWrap: 'wrap' }}>
      <Button label={pending ? 'Writing' : p.label} variant={p.primary === false ? 'outline' : 'primary'} busy={pending} onPress={() => void go()} testID="cal-write" />
      {res ? (res.ok ? <View testID="cal-write-done"><Small>{res.added > 0 ? `${res.added} posts written. They wait for approval.` : 'Every day of this month was already written.'}</Small></View>
        : <View testID="cal-write-error"><Small style={{ color: color.red }}>{res.message}</Small></View>) : null}
    </Row>
  );
};

export const Regenerate: ClientComp<{ month: string; id: string }> = ({ p, ctx }) => {
  const act = useAct();
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setPending(true);
    const r = await act('fn', 'marketing.regenerateCalendarPost', { month: p.month, id: p.id });
    setPending(false);
    setErr(r.ok ? null : r.message);
    if (r.ok) ctx.reload();
  };
  return (
    <Row style={{ flexWrap: 'wrap' }}>
      <Button label={pending ? 'Writing' : 'Regenerate'} variant="outline" busy={pending} onPress={() => void go()} testID={`cal-regen-${p.id.slice(0, 8)}`} />
      {err ? <Small style={{ color: color.red }}>{err}</Small> : null}
    </Row>
  );
};
