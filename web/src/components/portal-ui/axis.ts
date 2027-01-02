// The value axis of a line chart, shared by the site's LineChart and the app's (REQ-1144): the top of the scale, and up to
// five ticks, each word once (a small axis read "$0" five times). Values in cents, or counts with `whole`.
export function chartAxis(max: number, whole = false): { nice: number; word: (t: number) => string; ticks: number[] } {
  const p = Math.pow(10, Math.floor(Math.log10(max)));
  const n = max / p;
  const nice = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  const word = (t: number) => {
    if (whole) return String(t);
    const d = t / 100;
    if (d < 1000) return `$${Math.round(d)}`;
    const k = d / 1000;
    return `$${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  };
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((q) => (whole ? Math.round(q * nice) : q * nice)).filter((t, i, a) => a.findIndex((x) => word(x) === word(t)) === i);
  return { nice, word, ticks };
}
