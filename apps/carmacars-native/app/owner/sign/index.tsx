import { Text } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { color, space, type } from '@/theme';
import { Button, Card, Failed, H2, Notice, P, Screen, Small } from '@/ui/kit';
import { AgreementBlocks, COMMON, Fold, forgetSigned, Kicker, LoadFailed, Loading, PackageSign, Prepare, SIGN, SignProgress, SignSummary, useOwnerApi, useOwnerLoad,
  type DocBlock, type ProgressItem, type SignBox, type SummaryRow } from '@/ui/owner-docs';

// Sign your documents (the site's /owner/sign): every document the owner still signs, filled from their records, in one
// package; the key values with a Fix link each, the full text one tap away, then the signing steps and one button.
// Before approval: the agreements filled in, read only.
type Doc = { key: string; title: string; blocks: DocBlock[] };
type Data =
  | { mode: 'preview'; items: ProgressItem[]; rows: SummaryRow[]; docs: Doc[]; notice: string; pending: string }
  | { mode: 'sign'; items: ProgressItem[]; rows: SummaryRow[]; docs: Doc[]; intake: boolean; viewing: boolean; waiting: Array<{ id: string; name: string; status: string }> | null;
      prepare: { targets: unknown[]; titles: string[] } | null; spec: unknown; sign: SignBox | null };

export default function OwnerSign() {
  const router = useRouter();
  const call = useOwnerApi();
  const q = useOwnerLoad<Data>('owner.signPage', 'owner.signPage');
  if (q.loading) return <Loading label="Getting your documents ready" />;
  if (!q.data) {
    if (q.code === 'trouble') return (
      <Screen testID="sign-trouble">
        <Stack.Screen options={{ title: SIGN.pageTitle }} />
        <Text accessibilityRole="header" style={type.h1}>{SIGN.troubleTitle}</Text>
        <P>{SIGN.troubleBody}</P>
        <Button label={SIGN.troubleRetry} onPress={q.reload} />
        <Button label={SIGN.troubleBack} variant="ghost" onPress={() => router.replace('/owner' as never)} />
        <Small>{SIGN.troubleCall}</Small>
      </Screen>);
    return q.code === 'not_found' ? <LoadFailed error={q.error} code={q.code} onRetry={q.reload} /> : <Failed message={q.error ?? SIGN.troubleBody} onRetry={q.reload} />;
  }
  const d = q.data;
  if (d.mode === 'preview') return (
    <Screen onRefresh={q.reload} refreshing={q.refreshing} testID="owner-sign-preview">
      <Stack.Screen options={{ title: SIGN.pageTitle }} />
      <Kicker>{SIGN.previewKicker}</Kicker>
      <Text accessibilityRole="header" style={type.h1}>{SIGN.previewTitle}</Text>
      <P>{SIGN.previewLead}</P>
      <Notice tone="warn" title={SIGN.previewAlert}>{d.notice}</Notice>
      <SignProgress items={d.items} />
      <SignSummary rows={d.rows} title={SIGN.previewSummary} />
      <H2>{SIGN.docsTitle(d.docs.length)}</H2>
      <Small>{SIGN.previewDocsLead(d.pending.toLowerCase())}</Small>
      {d.docs.map((x) => <Fold key={x.key} title={x.title} testID="owner-preview-docs"><AgreementBlocks blocks={x.blocks} /></Fold>)}
      <Card style={{ marginTop: space.lg }}>
        <Text style={type.h3}>{SIGN.signTitle}</Text>
        <Small style={{ marginVertical: space.sm }}>{d.notice} {SIGN.previewEmail}</Small>
        <Button label={SIGN.previewButton} disabled hint={SIGN.previewWhy} onPress={() => undefined} testID="owner-preview-sign" />
        <Small>{SIGN.previewWhy}</Small>
        <Button label={COMMON.documents} variant="outline" onPress={() => router.push('/owner/documents' as never)} />
      </Card>
    </Screen>
  );
  const n = d.docs.length;
  return (
    <Screen onRefresh={q.reload} refreshing={q.refreshing} testID="owner-sign">
      <Stack.Screen options={{ title: SIGN.pageTitle }} />
      <Kicker>{n ? SIGN.kickerSome(n) : SIGN.kickerNone}</Kicker>
      <Text accessibilityRole="header" style={type.h1}>{n ? SIGN.titleSome : SIGN.titleNone}</Text>
      {n ? <P>{SIGN.lead}</P> : null}
      <SignProgress items={d.items} />
      {d.waiting ? (
        <Card testID="owner-waiting-cosigners">
          <Text style={type.h2}>{SIGN.cosignTitle}</Text>
          <P>{SIGN.cosignBody}</P>
          {d.waiting.map((c) => <Text key={c.id} style={type.body}>• {c.name}: {SIGN.cosignState(c.status)}</Text>)}
        </Card>
      ) : null}
      {!n ? (<>
        <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>{d.intake ? SIGN.emptyIntake : SIGN.emptyDone}</Text>
        <Button label={COMMON.documents} onPress={() => router.push('/owner/documents' as never)} />
      </>) : (<>
        <SignSummary rows={d.rows} />
        <H2>{SIGN.docsTitle(n)}</H2>
        <Small>{SIGN.docsLead}</Small>
        {d.docs.map((x) => <Fold key={x.key} title={x.title}><AgreementBlocks blocks={x.blocks} /></Fold>)}
        <Card style={{ marginTop: space.lg }}>
          <Text style={[type.h3, { marginBottom: space.sm }]}>{SIGN.signTitle}</Text>
          {d.viewing ? <Small>{COMMON.readOnly}</Small> : d.prepare ? <Prepare targets={d.prepare.targets} titles={d.prepare.titles} onDone={q.reload} />
            : d.sign ? <PackageSign box={d.sign} onSign={(input) => call('owner.signPackage', { body: { spec: d.spec, input } })} onSigned={forgetSigned} testID="owner-package" /> : null}
        </Card>
      </>)}
    </Screen>
  );
}
