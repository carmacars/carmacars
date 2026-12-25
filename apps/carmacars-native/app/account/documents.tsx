import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { AccDoc } from '@/logic/account/shared';
import { when } from '@/logic/format';
import { openSite } from '@/native';
import { color, font, space, type } from '@/theme';
import { Busy, Button, Empty, Failed, Line, Screen, Small } from '@/ui/kit';
import { Head, Section } from '@/ui/account/parts';
import { SortedList } from '@/ui/sorted-list';

// Your documents (/account/documents): the photo report of each rental checked in, then every agreement, receipt,
// statement and upload. A file opens from a short-lived signed link the server makes after the database checks it is yours.
const KIND: Record<string, string> = { rental_agreement: 'Rental agreement', receipt: 'Receipt', renter_statement: 'Statement', condition_report: 'Condition Report', coverage_proof: 'Proof of coverage', id_front: 'Licence, front', id_back: 'Licence, back', face: 'Selfie' };
const ID = ['id_front', 'id_back', 'face'];

export default function Documents() {
  const { api, config, open: go } = useApp();
  const r = useLoad<{ docs: AccDoc[]; reports: string[] }>('account:documents', () => api.call('account.documents'));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const open = async (d: AccDoc) => {
    setBusy(d.id); setErr(null);
    const x = await api.call('account.document', { params: { id: d.id } });
    setBusy(null);
    if (x.ok) await openSite(x.data.url, config?.site_url); else setErr(x.message);
  };
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="account-documents">
      <Stack.Screen options={{ title: 'Your documents' }} />
      <Head title="Your documents" purpose="Your rental agreements, receipts, statements and the photos you uploaded." />
      {r.loading ? <Busy label="Loading your documents" /> : !r.data ? <Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /> : (<>
        {r.data.reports.length > 0 ? (
          <Section title="Photo reports" testID="photo-reports">
            {r.data.reports.map((n, i) => (
              <View key={n}>
                {i > 0 ? <Line /> : null}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
                  <Text style={[type.body, { flexShrink: 1 }]}>Check-in and check-out, booking {n}</Text>
                  <Button label="View" variant="outline" style={{ marginBottom: 0, minHeight: 40 }} onPress={() => go(`/account/bookings/${encodeURIComponent(n)}/condition-report`)} />
                </View>
              </View>
            ))}
          </Section>
        ) : null}
        {err ? <Small style={{ color: color.red, marginBottom: space.sm }}>{err}</Small> : null}
        {!r.data.docs.length ? <Empty title="No documents yet." body="Agreements, receipts and statements appear here once you book." /> : (
          <Section>
            <SortedList list="renter-documents" rows={r.data.docs}>{(d, i) => (
              <View key={d.id} testID={`doc-${d.id}`}>
                {i > 0 ? <Line /> : null}
                <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{d.kind === 'rental_agreement' && d.title?.startsWith('Blind Spot') ? d.title : KIND[d.kind] ?? d.title}</Text>
                {ID.includes(d.kind) && d.purge_after ? <Small>Deleted after {when(d.purge_after, false)}</Small> : null}
                <Small>{[d.booking_number ? `Booking ${d.booking_number}` : null, when(d.created_at, false)].filter(Boolean).join(' · ')}</Small>
                {d.purged ? <Small>Deleted</Small>
                  : <Button label={ID.includes(d.kind) ? 'View' : 'Download'} variant="outline" busy={busy === d.id} onPress={() => void open(d)} style={{ marginTop: space.sm, alignSelf: 'flex-start', minHeight: 40 }} />}
              </View>
            )}</SortedList>
          </Section>
        )}
      </>)}
    </Screen>
  );
}
