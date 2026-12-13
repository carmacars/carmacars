import type { AdminPage } from '@/server/admin/api';
import { WalletStrip } from '@/features/payouts/WalletStrip';
import { PayoutBoard, type PayoutBoardData } from '@/features/payouts/PayoutBoard';

// Payouts (REQ-793, 6060): the shared board with the Admin's actions. Approve works during the Sunday Admin call only.
export async function Payouts({ ctx: { read }, sp }: { ctx: AdminPage; sp: Record<string, string | undefined> }) {
  const data = await read<PayoutBoardData>('payouts_board', { status: sp.status ?? '' });
  return <><WalletStrip /><PayoutBoard data={data} base="/admin/owner-money?tab=payouts" sp={sp} admin /></>;
}
