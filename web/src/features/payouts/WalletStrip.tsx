import { walletNow } from '@/server/airwallex-wallet';

const $ = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// REQ-1125: the Airwallex wallet balance, read live each time the page opens (no key, no click). Admin pages only.
export async function WalletStrip({ needCents = null }: { needCents?: number | null }) {
  const w = await walletNow();
  if (!w) return null;
  if (!w.lines) return <p className="small adm-late" data-testid="wallet-balance">Airwallex wallet balance could not be read ({w.error}). The API key needs the Balances read permission.</p>;
  const cad = w.lines.find((l) => l.currency === 'CAD');
  const others = w.lines.filter((l) => l.currency !== 'CAD' && l.total_cents > 0);
  const short = cad && needCents !== null && needCents > cad.available_cents;
  return (
    <p className={`small${short ? ' adm-late' : ''}`} data-testid="wallet-balance">
      Airwallex wallet (CAD): {cad ? <><strong>{$(cad.available_cents)}</strong> available, {$(cad.pending_cents)} pending</> : 'no CAD balance'}
      {others.map((l) => <span key={l.currency}>; {l.currency} {$(l.available_cents)} available</span>)}
      {short ? <> Short by {$(needCents - cad.available_cents)} for the payouts waiting: add CAD to the wallet.</> : null}
    </p>
  );
}
