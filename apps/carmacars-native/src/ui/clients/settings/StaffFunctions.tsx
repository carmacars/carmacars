// Mirrors web/src/features/staff/StaffFunctions.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Check, Small } from '@/ui/kit';
import { Disc, Pick, useCall } from './_ui';
import type { ClientComp } from '../types';

type StaffFn = 'cs' | 'fleet' | 'finance' | 'sales' | 'growth' | 'field';
const ALL: StaffFn[] = ['cs', 'fleet', 'finance', 'sales', 'growth', 'field'];
const STAFF_FN_LABEL: Record<StaffFn, string> = { cs: 'Customer service', fleet: 'Fleet', finance: 'Finance', sales: 'Sales', growth: 'Growth', field: 'Field work' };

export const StaffFunctions: ClientComp<{ user: string; functions: string[]; salesMode: string | null; fieldRole: string | null; testId?: string }> = ({ p, ctx }) => {
  const { busy, call } = useCall();
  const [fns, setFns] = useState<string[]>(p.functions);
  const [mode, setMode] = useState(p.salesMode ?? 'in_person');
  const [role, setRole] = useState(p.fieldRole ?? 'driver_detailer');
  const [msg, setMsg] = useState<string | null>(null);
  const toggle = (f: string, on: boolean) => setFns((x) => (on ? [...x.filter((y) => y !== f), f] : x.filter((y) => y !== f)));
  const save = async () => {
    setMsg(null);
    if (!fns.length) { setMsg('Choose at least one function.'); return; }
    const r = await call('admin', 'staff_functions', { user_id: p.user, functions: fns, sales_work_mode: fns.includes('sales') ? mode : null, field_function: fns.includes('field') ? role : null });
    if (!r.ok) { setMsg(r.message); return; }
    setMsg('Saved.'); ctx.reload();
  };
  return (
    <Disc title="Functions" testID={p.testId}>
      <Small>Staff work this person does</Small>
      {ALL.map((f) => <Check key={f} label={STAFF_FN_LABEL[f]} on={fns.includes(f)} onChange={(on) => toggle(f, on)} testID={`fn-${f}`} />)}
      {fns.includes('sales') ? <Pick label="Sales work" value={mode} options={[['in_person', 'In person'], ['remote', 'Remote']]} onChange={setMode} testID="fn-sales-mode" /> : null}
      {fns.includes('field') ? <Pick label="Field role" value={role} options={[['driver', 'Driver'], ['detailer', 'Detailer'], ['driver_detailer', 'Driver and detailer']]} onChange={setRole} testID="fn-field-role" /> : null}
      <View style={{ height: 4 }} />
      <Button label="Save functions" busy={busy} onPress={() => void save()} testID="fn-save" />
      {msg ? <Small>{msg}</Small> : null}
    </Disc>
  );
};
