// Mirrors web/src/features/tolls/SourceView.tsx: the notice beside its lines (a PDF page drawn, a photo or scan as it is, the rows of a CSV), the line being checked marked on its page.
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { Modal } from '@/ui/modal';
import Pdf from 'react-native-pdf';
import { color, radius, space } from '@/theme';
import { Button, Card, H2, Small } from '@/ui/kit';
import { cacheFile, textOf, useCall } from './_ui';
import type { Box } from './web';

export type Mark = (Box & { line?: number }) | null;
type Got = { uri: string; type: string; name: string; b64: string };
const cache = new Map<string, Got>();

export function SourceView({ readId, mime, name, mark, height = 340 }: { readId: string; mime: string | null; name: string | null; mark: Mark; height?: number }) {
  const src = `/api/staff/toll-read/${readId}/file`;
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(name ?? '');
  const isCsv = mime === 'text/csv' || /\.csv$/i.test(name ?? '');
  const { fn } = useCall();
  const [got, setGot] = useState<Got | null>(cache.get(src) ?? null);
  const [pages, setPages] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (got) return;
    let gone = false;
    void (async () => {
      const r = await fn<{ name: string; type: string; b64: string }>('claims.fetchFile', { path: src });
      if (gone) return;
      if (!r.ok) { setErr('The file could not be opened.'); return; }
      const g = { uri: await cacheFile(r.data), type: r.data.type, name: r.data.name, b64: isCsv ? r.data.b64 : '' };
      cache.set(src, g); setGot(g);
    })();
    return () => { gone = true; };
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  // a new line chosen: show its page
  const [seen, setSeen] = useState(mark);
  if (mark !== seen) { setSeen(mark); if (mark?.page) setPage(mark.page); }
  const csvLines = isCsv && got?.b64 ? textOf(got.b64).split(/\r?\n/).filter((x) => x.trim()).slice(0, 2000) : null;
  const scale = box && size ? Math.min(box.w / size.w, box.h / size.h) : 1;
  const pw = size ? size.w * scale : 0; const ph = size ? size.h * scale : 0;
  return (
    <Card testID="toll-source" style={{ marginBottom: space.md }}>
      <H2>The notice</H2>
      {isPdf && pages > 1 ? <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
        <Small>Page {page} of {pages}</Small>
        <Button variant="outline" label="Previous page" disabled={page <= 1} onPress={() => setPage(page - 1)} />
        <Button variant="outline" label="Next page" disabled={page >= pages} onPress={() => setPage(page + 1)} />
      </View> : null}
      {!isCsv ? <Button variant="outline" label={zoom ? 'Fit' : 'Zoom'} onPress={() => setZoom(!zoom)} /> : null}
      <View accessibilityLabel="The notice, as uploaded" style={{ height: zoom ? height * 2 : height, backgroundColor: color.track, borderRadius: radius.md, overflow: 'hidden' }}
        onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {err ? <Small style={{ color: color.red, padding: space.md }}>{err}</Small>
          : !got ? <Small style={{ padding: space.md }}>Opening the file</Small>
          : isPdf ? <View style={{ flex: 1 }}>
              <Pdf source={{ uri: got.uri }} page={page} singlePage fitPolicy={2} enablePaging style={{ flex: 1, backgroundColor: color.track }}
                onLoadComplete={(n, _p, s) => { setPages(n); setSize({ w: s.width, h: s.height }); }} onError={() => setErr('This page could not be drawn.')} />
              {mark && mark.page === page && size && box ? <View pointerEvents="none" style={{ position: 'absolute', left: (box.w - pw) / 2, width: pw, top: (box.h - ph) / 2 + Math.max(0, mark.y * ph - 2), height: Math.max(6, mark.h * ph + 4), backgroundColor: color.red, opacity: 0.25 }} /> : null}
            </View>
          : isCsv ? <View style={{ padding: space.sm }}>{(csvLines ?? []).map((l, i) => <Small key={i} style={mark?.line === i ? { color: color.red } : undefined}>{l}</Small>)}</View>
          : <Image source={{ uri: got.uri }} accessibilityLabel="The notice as uploaded" style={{ flex: 1 }} resizeMode="contain" />}
      </View>
    </Card>
  );
}

/** The same viewer in a sheet, for a line far down the list ("Show it on the notice"). */
export function SourceSheet({ readId, mime, name, mark, onClose }: { readId: string; mime: string | null; name: string | null; mark: Mark; onClose: () => void }) {
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: color.white, padding: space.md, paddingTop: space.xl }}>
        <SourceView readId={readId} mime={mime} name={name} mark={mark} height={520} />
        <Button label="Close" onPress={onClose} />
      </View>
    </Modal>
  );
}
