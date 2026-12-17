import 'server-only';
import { door, type Call } from '@/server/door';
import type { BankProvider } from '@/integrations/bank/types';

// Release 49 (3480): the Finance dashboard's server side: the bank comes from the database (imports and feeds). REQ-689: the
// live Stripe balance read is gone with the Stripe account.

/** A live bank feed's new lines and balance, through the same import as a file (dedupe and matching are the database's). */
export async function syncBankFeed(userId: string, call: Extract<Call, 'admin_do' | 'va_do'>, provider: BankProvider, aal?: 'aal1' | 'aal2' | null) {
  const { bankFeed } = await import('@/integrations/bank');
  const feed = await bankFeed(provider);
  if (!feed.connected) throw new Error(`No live bank feed is connected (${provider}): import the CSV or OFX download.`);
  const from = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
  let lines_new = 0, lines_matched = 0;
  const accounts = await feed.accounts();
  for (const a of accounts) {
    const [lines, bal] = await Promise.all([feed.transactions(a.ref, from), feed.balance(a.ref)]);
    const r = await door<{ lines_new: number; lines_matched: number }>(userId, call, 'bank_import', {
      account: { last4: a.last4, currency: a.currency, nickname: a.nickname, institution: provider === 'fake' ? 'fake' : 'rbc' },
      source: 'api', file_name: `${provider} feed`, balance_cents: bal.balance_cents, available_cents: bal.available_cents, balance_on: bal.as_of, balance_source: 'api', lines
    }, aal);
    lines_new += r.lines_new; lines_matched += r.lines_matched;
  }
  return { accounts: accounts.length, lines_new, lines_matched };
}
