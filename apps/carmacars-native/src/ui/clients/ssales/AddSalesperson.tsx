import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Button, Field } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import type { ClientComp, ClientProps } from '../types';
import { Pick } from './parts';

// web features/team/AddSalesperson.tsx (REQ-555): a manager adds a salesperson under themselves. They get an invitation
// email, the academy and onboarding like any hire.
type Mode = 'in_person' | 'remote';
function Add({ ctx }: ClientProps<Record<string, never>>) {
  const act = usePortalAct();
  const [pending, setPending] = useState(false);
  const [f, setF] = useState({ full_name: '', email: '', phone: '', city: '', work_mode: 'in_person' as Mode });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const submit = async () => {
    setPending(true);
    const r = await act<{ email: string }>('fn', 'ssales.inviteSalesperson', f);
    setPending(false);
    if (r.ok) { setErrs({}); setMsg({ ok: true, text: `Invitation sent to ${r.data.email}. They join your team.` }); setF({ ...f, full_name: '', email: '', phone: '', city: '' }); ctx.reload(); }
    else { setErrs(r.fieldErrors ?? {}); setMsg({ ok: false, text: r.message }); }
  };
  return (
    <View testID="team-add-salesperson">
      <Field label="Name" value={f.full_name} onChangeText={(t) => setF({ ...f, full_name: t })} error={errs.full_name} />
      <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={f.email} onChangeText={(t) => setF({ ...f, email: t })} error={errs.email} />
      <Field label="Phone (optional)" keyboardType="phone-pad" value={f.phone} onChangeText={(t) => setF({ ...f, phone: t })} />
      <Field label="City (optional)" value={f.city} onChangeText={(t) => setF({ ...f, city: t })} />
      <Pick label="Sales work" value={f.work_mode} options={[['in_person', 'In person'], ['remote', 'Remote']]} onChange={(m) => setF({ ...f, work_mode: m })} />
      <View style={{ gap: space.sm }}>
        <Button label={pending ? 'Inviting' : 'Invite'} busy={pending} onPress={() => void submit()} style={{ alignSelf: 'flex-start' }} />
        {msg ? <Appear><Text accessibilityRole={msg.ok ? undefined : 'alert'} accessibilityLiveRegion="polite" style={[type.small, !msg.ok && { color: color.red }]}>{msg.text}</Text></Appear> : null}
      </View>
    </View>
  );
}
export const AddSalesperson: ClientComp<Record<string, never>> = (props) => <Add {...props} />;
