import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { DOCS, FILE_PATHS, INVESTOR_INFO, STATEMENT, cents, day, monthYear } from '@/logic/investor';
import { space, type } from '@/theme';
import { Button, Notice, Screen, Small } from '@/ui/kit';
import { Gate, Panel, Term, useFile, useInvestor } from '@/ui/investor';

// One statement (app/investor/statements/[id]/page.tsx): what section 3.6 of the agreement requires. Another
// investor's statement reads as not found.
interface S { legal_name: string; agreement_number: string | null; return_month: string; opening_invested_cents: number; yearly_bps: number; days_earning: number; days_in_month: number;
  return_cents: number; withheld_tax_cents: number; disposition: string; status: string; payment_date: string; closing_invested_cents: number; paid_at: string | null; bank_last4: string | null;
  company: { legal_name: string | null; address: string | null } | null }

export default function Statement() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const file = useFile();
  const l = useInvestor<S>(`investor.statement:${id}`, 'investor.statement', { params: { id } });
  if (!l.data) return <><Stack.Screen options={{ title: STATEMENT.title('') }} /><Gate l={l} label="Loading the statement" failed={l.code === 'not_found' ? STATEMENT.notFound : DOCS.loadFailed} /></>;
  const s = l.data;
  const month = monthYear(s.return_month);
  const last = new Date(Date.UTC(Number(s.return_month.slice(0, 4)), Number(s.return_month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return (
    <Screen testID="statement" onRefresh={l.reload} refreshing={l.refreshing}>
      <Stack.Screen options={{ title: STATEMENT.title(month) }} />
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>{STATEMENT.title(month)}</Text>
      <Button label={STATEMENT.pdf} variant="outline" onPress={() => void file.open(FILE_PATHS.statement(id))} busy={!!file.busy} testID="statement-pdf" />
      {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
      <Panel>
        <Term k={STATEMENT.investor} v={s.legal_name} />
        <Term k={STATEMENT.agreement} v={s.agreement_number ?? ''} />
        <Term k={STATEMENT.opening} v={cents(s.opening_invested_cents)} info={{ text: INVESTOR_INFO.invested_amount, topic: 'the Invested Amount' }} />
        <Term k={STATEMENT.yearly} v={`${(s.yearly_bps / 100).toFixed(2)}%`} info={{ text: INVESTOR_INFO.yearly_percentage, topic: 'the Yearly Percentage' }} />
        <Term k={STATEMENT.days} v={DOCS.daysOf(s.days_earning, s.days_in_month)} />
        <Term k={STATEMENT.ret} v={cents(s.return_cents)} strong />
        {s.withheld_tax_cents > 0 ? <Term k={STATEMENT.tax} v={cents(s.withheld_tax_cents)} /> : null}
        <Term k={s.disposition === 'reinvest' ? STATEMENT.reinvested : STATEMENT.paid}
          v={s.disposition === 'reinvest' ? STATEMENT.reinvestedOn(day(last)) : s.paid_at ? STATEMENT.paidTo(s.bank_last4 ?? '', day(s.paid_at)) : STATEMENT.toBePaid(day(s.payment_date))} />
        <Term k={STATEMENT.closing} v={cents(s.closing_invested_cents)} strong />
      </Panel>
      <Small>{STATEMENT.footer} {s.company?.legal_name ?? ''}{s.company?.address ? `, ${s.company.address}` : ''}</Small>
    </Screen>
  );
}
