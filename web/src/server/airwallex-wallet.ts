import 'server-only';
import { airwallexOnly } from '@/integrations/payments';
import { walletView } from '@/features/api-access/airwallex-inspect';

// The live Airwallex wallet for the Admin pages (Payouts, Finance) and the payout guard: per currency, available (can be
// sent now), pending, total. null when Airwallex is not the processor; error when the key cannot read it (needs Balances read).
export type Wallet = { lines: ReturnType<typeof walletView>; error: null } | { lines: null; error: string };
export async function walletNow(): Promise<Wallet | null> {
  const a = await airwallexOnly();
  if (!a) return null;
  try { return { lines: walletView(await a.api.balances()), error: null }; }
  catch (e) { return { lines: null, error: e instanceof Error ? e.message.slice(0, 160) : 'error' }; }
}
