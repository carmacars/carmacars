import 'server-only';
import { rpc } from '@/lib/db/repo';
import { airwallexOnly } from '@/integrations/payments';
import { toIntent } from '@/integrations/payments/airwallex';
import { settleIntentEvent } from '@/server/intent-events';
import { recordAirwallexUntied } from '@/server/airwallex-untied';
import { sweepPlan } from '@/features/money/airwallex-sweep-plan';

// REQ-580: every Airwallex payment is paired with a booking or put in front of Finance. Runs with the deposit guard once
// the Airwallex key is set: the first run reads every payment since Nov 1 2026 (the one-off pairing of the charges taken
// before the site took Airwallex), later runs the days since the last good run. A payment the site started whose webhook
// never came is recorded as the webhook would (it already succeeded: nothing is captured); a payment of a connector link
// is recorded on its booking; any other raises the To do "An Airwallex payment is not on any booking". Never charges.
const SR = { role: 'service_role' as const };
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, SR) as Promise<unknown>;

export async function airwallexSweep(force = false): Promise<{ ran: boolean; checked: number; recorded: number; flagged: number; error?: string }> {
  const a = await airwallexOnly();
  if (!a) return { ran: false, checked: 0, recorded: 0, flagged: 0 };
  const due = (await call('server_airwallex_sweep_due', {})) as { due: boolean; since: string } | null;
  if (!due || (!due.due && !force)) return { ran: false, checked: 0, recorded: 0, flagged: 0 };
  const until = new Date();
  const out = { ran: true, checked: 0, recorded: 0, flagged: 0 };
  try {
    const all = [];
    for (let page = 0, more = true; more && page < 100; page++) {
      const l = await a.api.intents({ from_created_at: new Date(due.since).toISOString(), to_created_at: until.toISOString(), status: 'SUCCEEDED', page_num: page, page_size: 100 });
      all.push(...l.items);
      more = l.has_more;
    }
    out.checked = all.length;
    const known = all.length ? ((await call('server_airwallex_known', { p_ids: all.map((i) => i.id) })) as Record<string, unknown>) : {};
    const plan = sweepPlan(all, known);
    for (const i of plan.settle) {
      await settleIntentEvent(`sweep:${i.id}`, 'payment_intent.succeeded', { id: i.id, object: 'payment_intent', metadata: i.metadata ?? {} });
      out.recorded++;
    }
    for (const i of plan.untied) {
      const r = (await recordAirwallexUntied(a, toIntent(i, a.env), i.payment_link_id ?? null)) as { recorded?: string } | null;
      if (r?.recorded) out.recorded++; else out.flagged++;
    }
    await call('server_airwallex_sweep_save', { p: { ok: true, since: due.since, until: until.toISOString(), checked: out.checked, recorded: out.recorded, flagged: out.flagged } });
    return out;
  } catch (e) {
    const error = (e instanceof Error ? e.message : 'Airwallex could not be read').slice(0, 300);
    await call('server_airwallex_sweep_save', { p: { ok: false, since: due.since, until: until.toISOString(), error, checked: out.checked, recorded: out.recorded, flagged: out.flagged } }).catch(() => undefined);
    return { ...out, error };
  }
}
