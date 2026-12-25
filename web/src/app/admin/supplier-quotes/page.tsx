import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { tabOf } from '@/features/admin/hubs';
import { PageHead, Tabs } from '@/features/admin/ui';
import Link from '@/components/Link';
import { torontoToday } from '@/lib/dates';
import { SupplierQuoteForm } from '@/features/sourcing/SupplierQuoteForm';
import { AddItem, QuoteCompare, QuoteEmails, Offered, Suppliers } from '@/features/sourcing/SupplierQuotes';
import type { Board, QuoteEmail } from '@/features/sourcing/quote';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Supplier quotes', path: '/admin/supplier-quotes', noindex: true, description: 'Every supplier quote compared by product.' });
const BASE = '/admin/supplier-quotes';
const uuid = (v: string | undefined) => (v && /^[0-9a-f-]{36}$/.test(v) ? v : null);

// REQ-1340 (7555): every supplier quote in one place: the products we asked for, what was offered unasked, the suppliers
export default async function SupplierQuotesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read }, sp] = await Promise.all([page(BASE), searchParams]);
  const tab = tabOf(['compare', 'other', 'suppliers', 'add'] as const, sp.tab);
  const email = tab === 'add' ? uuid(sp.email) : null;
  const [b, mails] = await Promise.all([read<Board>('supplier_quotes'), tab === 'add' ? read<QuoteEmail[]>('supplier_quote_emails', email ? { id: email } : {}) : Promise.resolve([] as QuoteEmail[])]);
  const quote = b.items.flatMap((i) => i.quotes).find((q) => q.id === uuid(sp.quote)) ?? null;
  const mail = email ? mails[0] : undefined;
  return (<>
    <PageHead title={tab === 'add' ? (quote ? 'Change a quote' : 'Add a quote') : 'Supplier quotes'}>
      {tab !== 'add' && <><Link prefetch={false} className="btn btn--primary btn--sm" href={`${BASE}?tab=add`} data-testid="quote-add">Add a quote</Link><AddItem /></>}
    </PageHead>
    <Tabs label="Supplier quotes" current={tab === 'compare' || tab === 'add' ? BASE : `${BASE}?tab=${tab}`} items={[[BASE, 'Compare'], [`${BASE}?tab=other`, 'Not asked for', b.items.filter((i) => !i.requested).length], [`${BASE}?tab=suppliers`, 'Suppliers']]} />
    {tab === 'compare' && <QuoteCompare b={b} />}
    {tab === 'other' && <Offered b={b} />}
    {tab === 'suppliers' && <Suppliers b={b} />}
    {tab === 'add' && <>
      {!email && !quote && <QuoteEmails rows={mails} />}
      <SupplierQuoteForm day={torontoToday()} key={`${sp.quote ?? ''}${sp.email ?? ''}`} quote={quote} item={uuid(sp.item)} email={mail ? { id: mail.id, body: mail.body ?? '', from: mail.from, supplier_id: mail.supplier_id } : null}
        ctx={{ items: b.items.filter((i) => !i.closed || i.id === quote?.item_id).map((i) => ({ id: i.id, title: i.title })), suppliers: b.suppliers.map(({ id, name, platform, alipay, credit_card, other_payment }) => ({ id, name, platform, alipay, credit_card, other_payment })) }} />
    </>}
  </>);
}
