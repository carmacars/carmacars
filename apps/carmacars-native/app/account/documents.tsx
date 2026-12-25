import { useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import type { AccDoc } from '@/logic/account/shared';
import { when } from '@/logic/format';
import { openSite } from '@/native';
import { color, space } from '@/theme';
import { Busy, Empty, Failed, Screen, Small } from '@/ui/kit';
import { IconTile, ItemRow, SectionHead } from '@/ui/look';
import { SortedList } from '@/ui/sorted-list';

// Your documents (/account/documents): the photo report of each rental checked in, then every agreement, receipt,
// statement and upload. A file opens from a short-lived signed link the server makes after the database checks it is yours.
const KIND: Record<string, string> = { rental_agreement: 'Rental agreement', receipt: 'Receipt', renter_statement: 'Statement', condition_report: 'Condition Report', coverage_proof: 'Proof of coverage', id_front: 'Licence, front', id_back: 'Licence, back', face: 'Selfie' };
const ID = ['id_front', 'id_back', 'face', 'face_photo'];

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
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="account-documents" grouped>
      <Stack.Screen options={{ title: 'Your documents' }} />
      {r.loading ? <Busy label="Loading your documents" /> : !r.data ? <Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /> : (<>
        {r.data.reports.length > 0 ? (
          <View testID="photo-reports">
            <SectionHead title="Photo reports" style={{ marginTop: 0 }} />
            {r.data.reports.map((n) => <ItemRow key={n} lead={<IconTile icon="camera" size={44} />} title="Check-in and check-out" sub={`Booking ${n}`} onPress={() => go(`/account/bookings/${encodeURIComponent(n)}/condition-report`)} />)}
          </View>
        ) : null}
        {err ? <Small style={{ color: color.red, marginBottom: space.sm }}>{err}</Small> : null}
        {!r.data.docs.length ? <Empty title="No documents yet." icon="file" body="Agreements, receipts and statements appear here once you book." /> : (
          <View>
            {r.data.reports.length > 0 ? <SectionHead title="Documents" /> : null}
            <SortedList list="renter-documents" rows={r.data.docs}>{(d) => (
              <ItemRow key={d.id} testID={`doc-${d.id}`} lead={<IconTile icon={ID.includes(d.kind) ? 'user' : d.kind === 'receipt' || d.kind === 'renter_statement' ? 'wallet' : 'file'} size={44} />}
                title={(d.kind === 'rental_agreement' && d.title?.startsWith('Blind Spot') ? d.title : KIND[d.kind] ?? d.title) || 'Document'}
                sub={[d.booking_number ? `Booking ${d.booking_number}` : null, when(d.created_at, false), ID.includes(d.kind) && d.purge_after ? `Deleted after ${when(d.purge_after, false)}` : null].filter(Boolean).join(', ')}
                right={d.purged ? 'Deleted' : busy === d.id ? 'Opening' : null} label={`${ID.includes(d.kind) ? 'View' : 'Download'}: ${KIND[d.kind] ?? d.title}, ${when(d.created_at, false)}`} onPress={d.purged ? undefined : () => void open(d)} />
            )}</SortedList>
          </View>
        )}
      </>)}
    </Screen>
  );
}
