import { Text, View } from 'react-native';
import type { Loaded } from '@/app-state';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { DOCS, FILE_PATHS, INVESTOR_DOC_TAB_LIST, SIGN, STATEMENT, cents, day, fileKindWords, monthYear, type LibraryKind, type ReturnRow } from '@/logic/investor';
import { color, space, type } from '@/theme';
import { Button, Empty, Notice, Screen, Small } from '@/ui/kit';
import { DocRow, Gate, Panel, Tabs, useFile, useInvestor } from '@/ui/investor';
import { SignForm, type SignDoc, type SignWords } from '@/ui/investor-sign';
import { SignSummary } from '@/ui/owner-docs';
import { SortedList } from '@/ui/sorted-list';

// Documents (app/investor/documents/page.tsx): the statements, the documents to sign, the investor's files and the
// business documents, as four tabs. ?tab= opens one, as on the website.
type Key = (typeof INVESTOR_DOC_TAB_LIST)[number]['key'];
export interface SignList extends SignWords { open: Array<SignDoc & { extra?: unknown }>; signed: Array<{ id: string; title: string; method: string; signed_on: string; document_id: string | null; signed_document_id?: string | null; awaiting_countersignature?: boolean }>; summary: Array<{ label: string; value: string; fix?: string | null }> }

export default function Documents() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const router = useRouter();
  const current: Key = INVESTOR_DOC_TAB_LIST.find((t) => t.key === tab)?.key ?? 'statements';
  const sign = useInvestor<SignList>('investor.signList', 'investor.signList');
  return (
    <Screen grouped testID="investor-documents" onRefresh={sign.reload} refreshing={sign.refreshing}>
      <Stack.Screen options={{ title: DOCS.title }} />
      <Tabs tabs={INVESTOR_DOC_TAB_LIST} current={current} counts={{ sign: sign.data?.open.length ?? 0 }} onChange={(k) => router.setParams({ tab: k === 'statements' ? undefined : k })} />
      {current === 'sign' ? <SignTab l={sign} /> : current === 'files' ? <FilesTab /> : current === 'library' ? <LibraryTab /> : <StatementsTab />}
    </Screen>
  );
}

function StatementsTab() {
  const router = useRouter();
  const file = useFile();
  const l = useInvestor<{ rows: ReturnRow[]; years: Array<{ key: string; title: string; year: number }> }>('investor.statements', 'investor.statements');
  if (!l.data) return <Gate l={l} label="Loading your statements" failed={DOCS.loadFailed} />;
  const { rows, years } = l.data;
  const link = (label: string, path: string, testID?: string) => <Button key={path} variant="outline" label={label} onPress={() => void file.open(path)} busy={file.busy === path} testID={testID} />;
  return (
    <View testID="statements">
      <Small style={{ marginBottom: space.md }}>{DOCS.statementsPurpose}</Small>
      {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
      {!rows.length ? <View testID="statements-empty"><Empty title={DOCS.statementsEmptyTitle} body={DOCS.statementsEmptyBody} /></View> : <SortedList list="investor-statements" rows={rows}>{(r) => (
        <View key={r.id}>
          <DocRow badge="ST" title={monthYear(r.return_month)} amount={cents(r.return_cents)} onPress={() => router.push(`/investor/statements/${r.id}` as never)} testID={`statement-${r.id}`}
            meta={[`${DOCS.colInvested}: ${cents(r.opening_invested_cents)}`, `${DOCS.colDays}: ${DOCS.daysOf(r.days_earning, r.days_in_month)}`, r.disposition === 'reinvest' ? STATEMENT.reinvested : STATEMENT.paid,
              `${DOCS.colPaymentDate}: ${day(r.payment_date)}`, r.status.replace(/_/g, ' ')].join(' · ')} />
        </View>
      )}</SortedList>}
      {rows.length ? <Panel title={DOCS.downloadYear} testID="year-downloads">
        {[...new Set(rows.map((r) => r.return_month.slice(0, 4)))].sort().reverse().map((y) => <View key={y}>{link(DOCS.yearZip(y), FILE_PATHS.yearZip(y), `year-zip-${y}`)}{link(DOCS.yearCsv(y), FILE_PATHS.yearCsv(y))}</View>)}
      </Panel> : null}
      {years.length ? <Panel title={DOCS.yearly} testID="yearly">{years.map((y) => link(DOCS.yearlyPdf(y.title), FILE_PATHS.yearly(y.key)))}</Panel> : null}
    </View>
  );
}

function SignTab({ l }: { l: Loaded<SignList> }) {
  const file = useFile();
  if (!l.data) return <Gate l={l} label="Loading your documents" failed={DOCS.loadFailed} />;
  const { open, signed, summary } = l.data;
  return (
    <View>
      <Text accessibilityRole="header" style={type.h2}>{SIGN.title}</Text>
      <Small style={{ marginBottom: space.md }}>{open.length ? SIGN.leadOpen(open.length) : SIGN.leadNone}</Small>
      {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
      {open.length ? <>
        <SignSummary rows={summary} next={SIGN.checkNext} />
        <Panel title={SIGN.documents(open.length)} testID="sign-open">
          {open.map((x) => <DocRow key={x.id} badge={DOCS.badgePdf} title={x.title} meta={x.agreement_number ?? undefined} onPress={() => void file.open(FILE_PATHS.signDoc(x.document_id))} busy={file.busy === FILE_PATHS.signDoc(x.document_id)} testID="sign-read" />)}
          <Small>{SIGN.questions}</Small>
        </Panel>
        <Panel title={SIGN.sign}><SignForm docs={open} words={l.data} onDone={l.reload} /></Panel>
      </> : null}
      <Panel title={SIGN.signed} testID="sign-done">
        {signed.length ? signed.map((x) => {
          const doc = x.signed_document_id ?? x.document_id;
          return <DocRow key={x.id} badge={DOCS.badgePdf} title={x.title} testID={x.awaiting_countersignature ? 'awaiting-countersignature' : undefined}
            meta={[SIGN.signedHow(x.method === 'paper', day(x.signed_on)), x.awaiting_countersignature ? SIGN.countersign : ''].filter(Boolean).join(' · ')}
            onPress={doc ? () => void file.open(FILE_PATHS.signDoc(doc)) : undefined} busy={!!doc && file.busy === FILE_PATHS.signDoc(doc)} />;
        }) : <Small>{SIGN.nothingSigned}</Small>}
      </Panel>
    </View>
  );
}

function FilesTab() {
  const file = useFile();
  const l = useInvestor<Array<{ id: string; kind: string; title: string | null; created_at: string }>>('investor.files', 'investor.files');
  if (!l.data) return <Gate l={l} label="Loading your files" failed={DOCS.loadFailed} />;
  if (!l.data.length) return <View testID="investor-files-empty"><Empty title={DOCS.filesEmptyTitle} body={DOCS.filesEmptyBody} /></View>;
  return (
    <View testID="investor-files">
      {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
      <SortedList list="investor-files" rows={l.data}>{(d) => <DocRow key={d.id} badge={DOCS.badgePdf} title={d.title ?? fileKindWords(d.kind)} meta={`${fileKindWords(d.kind)} · ${day(d.created_at)}`}
        onPress={() => void file.open(FILE_PATHS.document(d.id))} busy={file.busy === FILE_PATHS.document(d.id)} />}</SortedList>
    </View>
  );
}

function LibraryTab() {
  const file = useFile();
  const l = useInvestor<Array<LibraryKind & { items: Array<LibraryKind['items'][number] & { href: string; version_line: string }> }>>('investor.library', 'investor.library');
  if (!l.data) return <Gate l={l} label="Loading the business documents" failed={DOCS.loadFailed} />;
  if (!l.data.length) return <View testID="investor-library-empty"><Empty title={DOCS.libraryEmptyTitle} body={DOCS.libraryEmptyBody} /></View>;
  return (
    <View testID="investor-library">
      {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
      {l.data.map((k) => (
        <View key={k.key} testID={`library-${k.key}`} style={{ marginBottom: space.md }}>
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{k.label}</Text>
          {(k.items as Array<LibraryKind['items'][number] & { href: string; version_line: string }>).map((i) => <DocRow key={i.id} badge={i.file_kind === 'link' ? DOCS.badgeDeck : DOCS.badgePdf} title={i.title} meta={`${k.label} · ${i.version_line}`} testID={`library-item-${i.id}`}
            onPress={() => void file.open(i.href)} busy={file.busy === i.href} />)}
        </View>
      ))}
      <Small style={{ color: color.muted }}>{DOCS.libraryNote}</Small>
    </View>
  );
}
