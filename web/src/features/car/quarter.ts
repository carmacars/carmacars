// REQ-1202 (Abbas, Dec 14: "i want the exact same angles"): the sample drawing of a three-quarter view. The other views have
// a flat drawing in studio.ts; a three-quarter needs depth, so one plain car is built in metres and seen through a level
// 50 mm camera, 45 degrees off the car's centre line, about 7 m away. Front three-quarter: the camera at the front left
// corner, the nose to the LEFT (as the sample cover). Rear three-quarter: the camera at the rear right corner, so the nose
// points to the RIGHT (as the sample rear34 drawing). Gemini copies only the camera from it. Pure: returns SVG.

type P = [number, number, number]; // x forward, y to the car's left, z up (metres)
type Dims = { len: number; wid: number; base: number; belt: number; roof: number; wb: number; wr: number; cab: [number, number, number, number] };
// cab: greenhouse x at the windscreen base, roof front, roof back, rear window base
const DIMS: Record<string, Dims> = {
  sedan: { len: 4.7, wid: 1.85, base: 0.26, belt: 0.94, roof: 1.44, wb: 2.8, wr: 0.34, cab: [0.85, 0.15, -0.95, -1.6] },
  fastback: { len: 4.6, wid: 1.88, base: 0.22, belt: 0.9, roof: 1.34, wb: 2.75, wr: 0.34, cab: [0.7, -0.05, -0.8, -1.9] },
  compact: { len: 4.3, wid: 1.8, base: 0.26, belt: 0.96, roof: 1.48, wb: 2.65, wr: 0.33, cab: [0.9, 0.25, -1.45, -2.05] },
  suv: { len: 4.7, wid: 1.9, base: 0.34, belt: 1.08, roof: 1.72, wb: 2.8, wr: 0.38, cab: [0.95, 0.35, -1.8, -2.25] },
  suvlg: { len: 5.2, wid: 2.0, base: 0.4, belt: 1.18, roof: 1.92, wb: 3.1, wr: 0.42, cab: [1.05, 0.45, -1.9, -2.4] },
  van: { len: 5.1, wid: 1.99, base: 0.3, belt: 1.05, roof: 1.78, wb: 3.05, wr: 0.36, cab: [1.6, 0.8, -2.2, -2.45] },
  roadster: { len: 4.4, wid: 1.86, base: 0.2, belt: 0.88, roof: 1.2, wb: 2.55, wr: 0.34, cab: [0.45, 0.0, -0.45, -0.8] }
};

export function quarterSvg(shape: string, colours: readonly [string, string, string], rear: boolean, w: number, h: number, fy: number): string {
  const d = DIMS[shape] ?? DIMS.sedan!;
  const [c1, c2, c3] = colours;
  const hl = d.len / 2, hw = d.wid / 2, a = Math.PI / 4, dist = 7, eye = rear ? 0.8 : 0.7;
  const cam: P = [(rear ? -1 : 1) * Math.cos(a) * dist, (rear ? -1 : 1) * Math.sin(a) * dist, eye];
  const f: P = [-cam[0] / dist, -cam[1] / dist, 0], r: P = [f[1], -f[0], 0];
  // camera coordinates: across, up, depth
  const view = (p: P): [number, number] => {
    const v: P = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
    const depth = v[0] * f[0] + v[1] * f[1];
    return [(v[0] * r[0] + v[1] * r[1]) / depth, -v[2] / depth];
  };
  const shapes: Array<{ pts: P[]; fill: string; stroke?: string }> = [];
  const poly = (pts: P[], fill: string, stroke?: string) => shapes.push({ pts, fill, stroke });
  const side = rear ? -1 : 1; // the side the camera sees: +1 the car's left, -1 its right
  const end = rear ? -1 : 1; // the end the camera sees
  const disc = (x: number, y: number, z: number, rad: number): P[] => Array.from({ length: 36 }, (_, i) => [x + rad * Math.cos(i / 36 * 2 * Math.PI), y, z + rad * Math.sin(i / 36 * 2 * Math.PI)]);
  const wheels = (y: number, hub: boolean) => {
    for (const x of [-d.wb / 2, d.wb / 2]) {
      poly(disc(x, y, d.wr, d.wr), '#060606');
      if (hub) { poly(disc(x, y * 1.005, d.wr, d.wr * 0.66), '#8d8d8d', '#1a1a1a'); poly(disc(x, y * 1.008, d.wr, d.wr * 0.16), '#141414'); }
    }
  };
  wheels(-side * (hw - 0.02), false); // far side, under the body
  // the greenhouse, narrower at the roof
  const [wb, rf, rb, bb] = d.cab, bw = hw - 0.08, tw = hw - 0.27;
  const cab = (s: number): P[] => [[wb, s * bw, d.belt], [rf, s * tw, d.roof], [rb, s * tw, d.roof], [bb, s * bw, d.belt]];
  const near = cab(side), far = cab(-side);
  const glassEnd: P[] = rear ? [near[3]!, near[2]!, far[2]!, far[3]!] : [near[0]!, near[1]!, far[1]!, far[0]!];
  poly(glassEnd, '#1b1d21', c2);
  poly(near, c2);
  poly([[wb - 0.14, side * bw, d.belt + 0.04], [rf - 0.03, side * tw, d.roof - 0.07], [rb + 0.03, side * tw, d.roof - 0.07], [bb + 0.16, side * bw, d.belt + 0.04]].map((p) => [p[0], p[1]! * 1.004, p[2]] as P), '#101216');
  poly([[-0.1, side * (bw - 0.02), d.belt], [-0.16, side * (tw + 0.02), d.roof - 0.07], [-0.07, side * (tw + 0.02), d.roof - 0.07], [-0.01, side * (bw - 0.02), d.belt]].map((p) => [p[0], p[1]! * 1.01, p[2]] as P), c3);
  // the body: the end the camera sees, then the near side with its wheel arches
  const front = (y: number): P[] => [[hl - 0.12, y, d.belt - 0.14], [hl, y, d.belt - 0.3], [hl - 0.12, y, d.base]];
  const back = (y: number): P[] => [[-hl + 0.12, y, d.base], [-hl, y, d.belt - 0.28], [-hl + 0.12, y, d.belt - 0.02]];
  const edge = rear ? back : front, y = side * hw;
  poly([...edge(y), ...edge(-y).reverse()], c3, c1);
  poly([...back(y), [bb, y, d.belt], [wb, y, d.belt], ...front(y)], c2, c1);
  for (const x of [-d.wb / 2, d.wb / 2]) poly(disc(x, side * (hw + 0.004), d.wr, d.wr * 1.14).map((p) => [p[0], p[1], Math.max(p[2], d.base)] as P), '#0b0b0b');
  wheels(side * (hw + 0.008), true);
  // lights, grille or boot line, mirror
  const ex = end * (hl - 0.02), lz = d.belt - 0.24;
  for (const s of [-1, 1]) poly([[ex, s * (hw - 0.14), lz + 0.1], [ex, s * (hw - 0.52), lz + 0.08], [ex, s * (hw - 0.5), lz - 0.04], [ex, s * (hw - 0.16), lz - 0.02]], rear ? '#E0121C' : '#f4f6f8');
  if (rear) poly([[ex, -0.34, lz - 0.08], [ex, 0.34, lz - 0.08], [ex, 0.34, lz - 0.24], [ex, -0.34, lz - 0.24]], c2);
  else poly([[ex, -0.36, lz + 0.06], [ex, 0.36, lz + 0.06], [ex, 0.28, lz - 0.2], [ex, -0.28, lz - 0.2]], '#0a0a0a', '#555');
  poly([[wb - 0.02, side * hw, d.belt + 0.02], [wb - 0.06, side * (hw + 0.2), d.belt + 0.04], [wb - 0.08, side * (hw + 0.2), d.belt + 0.17], [wb - 0.12, side * hw, d.belt + 0.1]], c3);

  // fit the car into the frame: 74 per cent of the width, its lowest point on the floor line
  const all = shapes.flatMap((s) => s.pts.map(view));
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const k = Math.min((w * 0.74) / (maxX - minX), (fy - h * 0.12) / (maxY - minY));
  const at = (p: P) => { const [x, z] = view(p); return `${((x - (minX + maxX) / 2) * k + w / 2).toFixed(1)},${((z - maxY) * k + fy + h * 0.02).toFixed(1)}`; };
  return shapes.map((s) => `<polygon points="${s.pts.map(at).join(' ')}" fill="${s.fill}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="2"` : ''}/>`).join('');
}
