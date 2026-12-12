// Mobile API routes for owner money: statements, invoices, payouts, banking, rewards (REQ-844 slice 4). Spread into ROUTES in ../contract.ts.
import { bag, obj, oneOf, opt, str } from '../shape.ts';
import { bare, get, send, type RouteTable } from '../route-def.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const field = (max: number) => opt(str({ max }));

export const OWNER_MONEY = {
  // Money (statements, payouts, invoices) and Account > Banking: the owner's home read, the month to date and the repair costs
  'owner.money': get('/owner/money'),
  // one statement with its period in words and the fee day (app/owner/statements/[id]/page.tsx)
  'owner.statementPage': get('/owner/statements/:id/page'),
  // one invoice with how to pay it (card state, e-Transfer and direct deposit)
  'owner.invoice': get('/owner/invoices/:number'),
  'owner.invoicePayStart': bare('POST', '/owner/invoices/:number/payment'),
  'owner.invoicePayFake': send('POST', '/owner/invoices/:number/payment/fake', obj({ intentId: str({ min: 3, max: 200 }), card: str({ max: 30, trim: false }), name: str({ max: 120 }), exp: str({ max: 10 }) })),
  // REQ-1023 (6541): combine my open invoices into one, or split one I combined (features/owner/CombineInvoices.tsx)
  'owner.invoiceCombine': send('POST', '/owner/invoices/combine', obj({ action: oneOf('combine', 'split'), id: opt(str({ max: 40 })) })),
  // 6613: take open invoices off the payout or pay them first (features/owner/PayoutChoice.tsx)
  'owner.payoutChoice': send('POST', '/owner/payout-choice', obj({ choice: oneOf('deduct', 'pay_first') })),
  'owner.invoicePayFinish': send('POST', '/owner/invoices/:number/payment/finish', obj({ intentId: str({ min: 3, max: 200 }) })),
  // a statement or invoice PDF: the site's own /files/<kind>/<id>, with a five minute link for this person and this file
  'owner.fileLink': send('POST', '/owner/files', obj({ kind: oneOf('owner_statement', 'owner_invoice', 'owner_fee_breakdown'), id: str({ re: UUID, what: 'the document' }) })),
  // Banking: where we pay you, and the pre-authorized debit
  'owner.payoutAccount': send('POST', '/owner/payout-account', obj({ method: oneOf('bank_transfer', 'e_transfer'), account_holder: field(120), institution_no: field(10),
    transit_no: field(10), account_no: field(30), e_transfer_email: field(200) })),
  'owner.debitSetup': send('POST', '/owner/debit', obj({ holder: str({ max: 120 }), institution: str({ max: 10 }), transit: str({ max: 10 }), account: str({ max: 30 }) })),
  // Rewards: redeem a kit, ask for an upgrade, cancel it; the game card and the friends and family QR
  'owner.rewardDo': send('POST', '/owner/rewards', obj({ action: oneOf('redeem_kit', 'upgrade_ask', 'upgrade_cancel'), p: bag({ maxBytes: 4000 }) })),
  'owner.rewardsExtra': get('/owner/rewards/extra'),
} as const satisfies RouteTable;
