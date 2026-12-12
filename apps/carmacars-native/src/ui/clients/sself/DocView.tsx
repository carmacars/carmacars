import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import type { ClientComp } from '../types';
import { radius, space } from '@/theme';
import { Button, Notice, Small } from '@/ui/kit';
import { openSite } from '@/native';
import { small, useFn } from './parts';

// features/docs-view/DocView (r48, 3071): the View button of a reviewed renter document. Each press asks the server for a
// one-minute private link (the view is written to the audit log) and shows the image here, or opens a PDF in the in-app
// viewer. After the 90-day purge the line reads "Removed on <date>". removedOn is features/docs-view/types.ts, copied.
const removedOn = (at: string) => `Removed on ${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(at.length === 10 ? `${at}T12:00:00Z` : at))}`;
type R = { url?: string | null; mime_type?: string | null; removed_on?: string | null };

export const DocView: ClientComp<{ upload: string; label: string; purgedAt?: string | null; call?: 'ops_read' | 'va_read' | 'field_read'; testId?: string }> = ({ p }) => {
  const fn = useFn();
  const [shown, setShown] = useState<{ url: string; pdf: boolean } | null>(null);
  const [removed, setRemoved] = useState<string | null>(p.purgedAt ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tid = p.testId ?? `doc-view-${p.upload}`;
  if (removed) return <Small>{removedOn(removed)}</Small>;
  const open = async () => {
    setErr(null); setBusy(true);
    const r = await fn<R>('docView', { upload: p.upload, call: p.call ?? 'ops_read' }).catch(() => null);
    setBusy(false);
    if (!r) { setErr('Something went wrong. Try again.'); return; }
    if (!r.ok) { setErr(r.message); return; }
    if (r.data.removed_on) { setRemoved(r.data.removed_on); return; }
    if (r.data.url) setShown({ url: r.data.url, pdf: r.data.mime_type === 'application/pdf' });
  };
  return (
    <View testID={tid}>
      {!shown ? <Button label={busy ? 'Opening' : 'View'} variant="outline" busy={busy} style={small} onPress={() => void open()} hint={`View ${p.label}`} testID={`${tid}-open`} /> : null}
      {shown ? (shown.pdf
        ? <Button label="Open the PDF (link valid one minute)" variant="outline" style={small} onPress={() => void openSite(shown.url)} testID={`${tid}-link`} />
        : <Image source={{ uri: shown.url }} cachePolicy="none" contentFit="contain" accessibilityLabel={p.label} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, marginBottom: space.sm }} testID={`${tid}-img`} />) : null}
      {shown ? <Button label="Hide" variant="ghost" style={small} onPress={() => setShown(null)} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
};
