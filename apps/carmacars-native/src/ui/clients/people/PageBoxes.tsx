// The pages of a PDF (react-native-pdf, one page per sheet) with the boxes placed on them (fractions of the page), moved
// and resized with a finger: the pages of PdfLayoutEditor and PartnerFields (the website draws them with pdf.js).
import { useRef, useState } from 'react';
import { PanResponder, Pressable, Text, View } from 'react-native';
import Pdf from 'react-native-pdf';

import { color, space, type } from '@/theme';
import { OWN_DRAG } from '@/ui/hold-page';

export interface PlacedBox { id: string; page: number; x: number; y: number; w: number; h: number; label: string; tint: string }
type Patch = { x?: number; y?: number; w?: number; h?: number };

function BoxView({ b, width, height, on, readOnly, dim, onSelect, onChange }: { b: PlacedBox; width: number; height: number; on: boolean; readOnly: boolean; dim?: boolean; onSelect: () => void; onChange: (p: Patch) => void }) {
  const start = useRef(b);
  start.current = b;
  const base = useRef(b);
  const move = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !readOnly, onMoveShouldSetPanResponder: () => !readOnly,
    onPanResponderGrant: () => { base.current = start.current; onSelect(); },
    onPanResponderMove: (_e, g) => onChange({ x: base.current.x + g.dx / Math.max(1, width), y: base.current.y + g.dy / Math.max(1, height) })
  })).current;
  const size = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !readOnly, onMoveShouldSetPanResponder: () => !readOnly,
    onPanResponderGrant: () => { base.current = start.current; onSelect(); },
    onPanResponderMove: (_e, g) => onChange({ w: base.current.w + g.dx / Math.max(1, width), h: base.current.h + g.dy / Math.max(1, height) })
  })).current;
  return (
    <View nativeID={readOnly ? undefined : OWN_DRAG} {...move.panHandlers} accessibilityRole="button" accessibilityLabel={b.label} accessibilityState={{ selected: on }} testID="page-box"
      style={{ position: 'absolute', left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, borderWidth: on ? 2 : 1.5, borderStyle: on ? 'solid' : 'dashed', borderColor: b.tint, backgroundColor: `${b.tint}${dim ? '10' : '30'}`, overflow: 'hidden' }}>
      <Text numberOfLines={2} style={{ fontSize: 10, lineHeight: 11, color: b.tint, padding: 1 }}>{b.label}</Text>
      {!readOnly && on ? <View nativeID={OWN_DRAG} {...size.panHandlers} accessibilityLabel="Resize" style={{ position: 'absolute', right: 0, bottom: 0, width: 22, height: 22, backgroundColor: b.tint }} /> : null}
    </View>
  );
}

export function PageBoxes({ uri, pages, aspects, boxes, sel, readOnly = false, dimmed, onSelect, onChange, onPages, footer, testID }: { uri: string; pages: number; aspects?: number[]; boxes: PlacedBox[]; sel: string | null; readOnly?: boolean; dimmed?: (b: PlacedBox) => boolean;
  onSelect: (id: string | null) => void; onChange: (id: string, p: Patch) => void; /** the page count and the first page's size, from the PDF itself */ onPages?: (n: number, aspect: number) => void;
  /** under each page (the website's "Page n: add" buttons) */ footer?: (n: number) => React.ReactNode; testID?: string }) {
  const [width, setWidth] = useState(0);
  const [first, setFirst] = useState<number | null>(null);
  return (
    <View testID={testID} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {Array.from({ length: Math.max(1, pages) }, (_, i) => {
        const height = width / (aspects?.[i] ?? first ?? 0.773);
        return (
          <View key={i} style={{ marginBottom: space.md }}>
            <Pressable testID={`pa-page-${i + 1}`} accessibilityLabel={`Page ${i + 1}`} onPress={() => onSelect(null)} style={{ width: '100%', height, backgroundColor: color.white, borderWidth: 1, borderColor: color.line }}>
              {width > 0 ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: width - 2, height: height - 2 }}>
                <Pdf source={{ uri }} page={i + 1} singlePage fitPolicy={0} scrollEnabled={false} enablePaging={false} style={{ width: width - 2, height: height - 2, backgroundColor: color.white }}
                  onLoadComplete={(n, _p, size) => { if (i === 0) { const a = size.width / Math.max(1, size.height); setFirst(a); onPages?.(n, a); } }} />
              </View> : null}
              {boxes.filter((b) => b.page === i + 1).map((b) => <BoxView key={b.id} b={b} width={width} height={height} on={sel === b.id} readOnly={readOnly} dim={dimmed?.(b)} onSelect={() => onSelect(b.id)} onChange={(p) => onChange(b.id, p)} />)}
            </Pressable>
            <Text style={[type.small, { marginTop: 2 }]}>Page {i + 1} of {Math.max(1, pages)}</Text>
            {footer?.(i + 1)}
          </View>
        );
      })}
    </View>
  );
}
