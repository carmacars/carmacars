import type { CardPayments } from './card-pay';
import { PAY_OFFLINE } from '@/features/app-words/owner-money';

// r50 hotfix2 (5110): how to pay without a card, on every invoice and pay page: Interac e-Transfer to the Program setting's
// address and, when the account is set (cc_pay_*), direct deposit. Server rendered; the values come from
// app.card_payments_state, never from code.
export function PayOffline({ card, reference, amount, title = PAY_OFFLINE.title, testId = 'pay-offline' }: {
  card: Pick<CardPayments, 'e_transfer_email' | 'direct_deposit'> | null | undefined; reference: string; amount?: string | null; title?: string; testId?: string;
}) {
  const dd = card?.direct_deposit ?? null;
  return (
    <section className="pt-card stack" aria-labelledby={`${testId}-h`} data-testid={testId}>
      <h2 className="d4" id={`${testId}-h`}>{title}</h2>
      <dl className="pt-dl">
        <div><dt>{PAY_OFFLINE.to}</dt><dd><b data-testid={`${testId}-email`}>{card?.e_transfer_email ?? PAY_OFFLINE.toFallback}</b></dd></div>
        <div><dt>{PAY_OFFLINE.message}</dt><dd><b>{reference}</b></dd></div>
        {amount ? <div><dt>{PAY_OFFLINE.amount}</dt><dd><b className="num">{amount}</b></dd></div> : null}
      </dl>
      {dd && (
        <>
          <p className="small">{PAY_OFFLINE.depositLead}<b>{reference}</b>{PAY_OFFLINE.depositRef}</p>
          <dl className="pt-dl" data-testid={`${testId}-deposit`}>
            {dd.account_name ? <div><dt>{PAY_OFFLINE.accountName}</dt><dd>{dd.account_name}</dd></div> : null}
            {dd.bank ? <div><dt>{PAY_OFFLINE.bank}</dt><dd>{dd.bank}</dd></div> : null}
            <div><dt>{PAY_OFFLINE.institution}</dt><dd className="num">{dd.institution}</dd></div>
            <div><dt>{PAY_OFFLINE.transit}</dt><dd className="num">{dd.transit}</dd></div>
            <div><dt>{PAY_OFFLINE.account}</dt><dd className="num">{dd.account}</dd></div>
          </dl>
        </>
      )}
      <p className="small muted">{PAY_OFFLINE.foot}</p>
    </section>
  );
}
