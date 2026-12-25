import { Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { color, font, space, type } from '@/theme';
import { Appear, Badge, Button, Card, H2, Notice, P, Row, Screen, Small } from '@/ui/kit';
import { DOCS, govFormKind, LoadFailed, Loading, madeOn, missingList, screenFormStatus, useOpenDoc, useOwnerLoad, WITNESSED, WITNESSED_STATUS, witnessIntro } from '@/ui/owner-docs';
import { SortedList } from '@/ui/sorted-list';

// Documents (the site's /owner/documents): the partner agreement, Forms A and B to sign on screen, Forms C and D with
// witnesses, the agreements and files, and each car's government forms with their signature state.
interface Data {
  partner: boolean; signing_needed: boolean; pending: boolean;
  screen: Array<{ code: string; title: string; status: string; method: string | null; signed_at: string | null }>;
  witnessed: Array<{ code: 'C' | 'D1'; vehicle_id: string | null; vehicle_name: string | null; title: string; witnesses: number; status: string; reject_reason: string | null }>;
  docs: Array<{ id: string; title: string; kind: string; vehicle: string | null; created_at: string }>;
  forms: Array<{ id: string; form_code: string; official: boolean; status: string; has_pdf: boolean; vehicle_name: string; generated_at: string; missing: string[]; sign: { text: string; state: string | null; car: string; needed: boolean } | null }>;
}
// "Fri, Dec 11, 2026", as the website's Documents page writes a date
const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

export default function OwnerDocuments() {
  const router = useRouter();
  const { open } = useApp();
  const doc = useOpenDoc();
  const q = useOwnerLoad<Data>('owner.documents', 'owner.documents');
  if (q.loading) return <Loading label="Loading your documents" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const d = q.data;
  const go = (path: string) => router.push(path as never);
  return (
    <Screen onRefresh={q.reload} refreshing={q.refreshing} testID="owner-documents">
      <Stack.Screen options={{ title: DOCS.title }} />
      <Text accessibilityRole="header" style={type.h1}>{DOCS.title}</Text>
      <P>{DOCS.purpose}</P>
      {doc.error ? <Notice tone="bad">{doc.error}</Notice> : null}

      {d.partner ? (
        <Card style={{ borderColor: color.red }} testID="owner-partner-agreement">
          <Text style={type.h3}>{DOCS.partnerTitle}</Text>
          <Small style={{ marginVertical: space.sm }}>{DOCS.partnerBody}</Small>
          <Button label={DOCS.partnerButton} onPress={() => go('/owner/partner-agreement')} testID="partner-agreement-link" />
        </Card>
      ) : null}

      {d.screen.length ? (<>
        <H2>{DOCS.screenTitle}</H2>
        {d.screen.map((f, i) => (
          <Appear key={f.code} delay={Math.min(i, 6) * 40}>
            <Card onPress={() => go(`/owner/documents/screen/${f.code.toLowerCase()}`)} label={f.title} testID="owner-screen-forms">
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}><Badge label={DOCS.screenBadge} tone={f.status !== 'signed' ? 'red' : 'muted'} /><Text style={[type.h3, { marginTop: space.xs }]}>{f.title}</Text>
                  <Small>{f.signed_at ? day(f.signed_at) : DOCS.screenMeta}</Small></View>
                <Badge label={screenFormStatus(f.status, f.method)} tone={f.status === 'signed' ? 'muted' : 'red'} />
              </Row>
            </Card>
          </Appear>
        ))}
      </>) : null}

      {d.witnessed.length ? (<>
        <H2>{DOCS.witnessTitle}</H2>
        <Small style={{ marginBottom: space.sm }}>{witnessIntro(d.witnessed)}</Small>
        {d.witnessed.map((f, i) => {
          const href = f.code === 'C' ? (f.vehicle_id ? `/owner/documents/form-c/${f.vehicle_id}` : null) : '/owner/documents/form-d';
          const openForm = f.status === 'needed' || f.status === 'rejected';
          return (
            <Appear key={`${f.code}:${f.vehicle_id ?? ''}`} delay={Math.min(i, 6) * 40}>
              <Card testID={`witnessed-${f.code}${f.vehicle_id ? `-${f.vehicle_id}` : ''}`}>
                <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Text style={[type.h3, { flex: 1 }]}>{f.title}</Text><Badge label={WITNESSED_STATUS[f.status] ?? f.status} tone="muted" /></Row>
                {f.vehicle_name ? <Small>{f.vehicle_name}</Small> : null}
                {f.status === 'rejected' && f.reject_reason ? <Notice tone="bad" title={WITNESSED.whatToFix}>{f.reject_reason}</Notice> : null}
                {openForm && href ? (<>
                  <Small style={{ marginVertical: space.sm }}>{WITNESSED.how(f.witnesses)}</Small>
                  <Button label={WITNESSED.button(f.code)} onPress={() => go(href)} testID={f.code === 'C' ? 'form-c-screen-link' : 'form-d-screen-link'} />
                </>) : null}
              </Card>
            </Appear>
          );
        })}
      </>) : null}

      <H2>{DOCS.filesTitle}</H2>
      {d.docs.length ? <SortedList list="owner-my-documents" rows={d.docs}>{(x, i) => (
        <Appear key={x.id} delay={Math.min(i, 8) * 30}>
          <Card onPress={() => void doc.open(x.id)} label={x.title} testID="owner-docs">
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}><Text style={type.h3}>{x.title}</Text><Small>{[x.kind, x.vehicle, day(x.created_at)].filter(Boolean).join(' · ')}</Small></View>
              <Text style={{ color: color.red, fontFamily: font.semi }}>{doc.busy === x.id ? '…' : 'PDF'}</Text>
            </Row>
          </Card>
        </Appear>
      )}</SortedList> : (
        <Text style={[type.body, { color: color.muted }]}>{DOCS.filesEmpty} {d.signing_needed ? <Text accessibilityRole="link" style={{ color: color.red, fontFamily: font.semi }} onPress={() => go('/owner/sign')}>{DOCS.signNow}</Text> : null}</Text>
      )}
      {d.pending ? <Text style={[type.small, { marginTop: space.sm }]} testID="owner-docs-preview"><Text accessibilityRole="link" style={{ color: color.red, fontFamily: font.semi }} onPress={() => go('/owner/sign')}>{DOCS.previewLink}</Text>{DOCS.previewRest}</Text> : null}

      <Card style={{ marginTop: space.lg }} testID="owner-gov-forms">
        <Text style={type.h3}>{DOCS.govTitle}</Text>
        <Small style={{ marginVertical: space.sm }}>{DOCS.govBody}</Small>
        {d.forms.length ? d.forms.map((f) => (
          <Card key={f.id} onPress={() => (f.official ? go(`/owner/documents/forms/${f.id}/official`) : open(`/owner/documents/forms/${f.id}`))} label={f.form_code}>
            <Badge label={DOCS.govBadge} tone="dark" />
            <Text style={[type.h3, { marginTop: space.xs }]}>{f.form_code}</Text>
            <Small>{govFormKind(f)} · {f.vehicle_name} · {madeOn(day(f.generated_at))}</Small>
            {f.missing.length ? <Small>{missingList(f.missing)}</Small> : null}
            {f.sign ? (
              <Row style={{ marginTop: space.xs }}>
                <Text style={[type.small, { fontFamily: font.semi, color: color.ink }]} testID="owner-gov-form-sign">{f.sign.text}</Text>
                {f.sign.needed ? <Text accessibilityRole="link" style={[type.small, { color: color.red, fontFamily: font.semi }]} onPress={() => go(`/owner/sign/forms/${f.sign!.car}`)}>{f.sign.state === 'changed' ? DOCS.signAgain : DOCS.sign}</Text> : null}
              </Row>
            ) : null}
          </Card>
        )) : <Small>{DOCS.govEmpty}</Small>}
        <Small style={{ marginTop: space.sm }}>{DOCS.govPay}</Small>
      </Card>
    </Screen>
  );
}
