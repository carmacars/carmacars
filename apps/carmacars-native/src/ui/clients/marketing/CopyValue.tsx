// Mirrors web/src/features/marketplace/CopyValue.tsx
import type { ClientComp } from '../types';
import { Button } from '@/ui/kit';
import { useCopy } from './_ui';

// A small Copy button beside one value of a Marketplace kit (migration 0410).
export const CopyValue: ClientComp<{ value: string; label: string }> = ({ p }) => {
  const [done, copy] = useCopy(1400);
  if (!p.value) return null;
  return <Button label={done ? 'Copied' : 'Copy'} variant="outline" size="sm" style={{ marginBottom: 0 }} hint={`Copy ${p.label}`} onPress={() => void copy(p.value)} />;
};
