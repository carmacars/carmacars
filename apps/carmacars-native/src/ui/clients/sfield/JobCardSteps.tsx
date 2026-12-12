import type { ClientComp } from '../types';
import type { Card } from './model';
import { Done } from './parts';
import { AddonTicks, CleanCheck } from './Steps';

// web/src/features/field-portal/JobCardSteps.tsx: on a pickup or return screen, the clean check (before the pickup, after the
// return) and the add-ons ticked as in the car. The pickup is refused until every add-on is ticked or an Admin overrides.
export const JobCardSteps: ClientComp<{ c: Card }> = ({ p: { c }, ctx }) => {
  const clean = c.clean;
  const showClean = clean && !clean.done && (c.leg === 'pickup' || c.status === 'done' || c.status === 'in_progress');
  return (
    <>
      {clean?.done ? <Done text="Clean check done" testID="clean-done" /> : null}
      {showClean ? <CleanCheck c={c} ctx={ctx} /> : null}
      {c.leg === 'pickup' && (c.addons?.length ?? 0) > 0 && c.status !== 'done' ? <AddonTicks addons={c.addons ?? []} ctx={ctx} /> : null}
    </>
  );
};
