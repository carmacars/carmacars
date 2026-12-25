import { STEPS, biggestDrops, share, totalOf, type FunnelData } from './funnel';

const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
const num = (n: number | null) => (n == null ? 'n/a' : n.toLocaleString('en-CA'));

// The weekly funnel (REQ-659): visit to booking, week by week, each step with its share of the step before. Two chains
// because a request can come by phone or chat as well as the form: visits (what people did on the site) and requests
// (what became of the requests, from the bookings themselves). "n/a" is a step we no longer have the events for.
export function FunnelReport({ d }: { d: FunnelData }) {
  const drops = biggestDrops(totalOf(d.weeks, 4));
  return (
    <>
      <p className="fn-note">Each week starts Monday (Toronto). The small figure under a number is its share of the step above it. Bots and staff are left out. The week marked (now) is still running and is left out of the drops.</p>
      <div>
        <h2 className="h3">Biggest drop, last 4 finished weeks</h2>
        {drops.length ? (
          <ul className="fn-drops" data-testid="funnel-drops">
            {drops.map((x) => <li key={x.chain}><strong>{x.chain === 'visit' ? 'Visits' : 'Requests'}:</strong> {x.pct}% are lost between {x.from.toLowerCase()} and {x.to.toLowerCase()} ({x.lost.toLocaleString('en-CA')} people).</li>)}
          </ul>
        ) : <p className="fn-note">Not enough finished weeks yet.</p>}
      </div>
      <div className="fn-scroll">
        <table className="fn-table" data-testid="funnel-table">
          <thead><tr><th scope="col">Step</th>{/* order: weeks across, a chart */ d.weeks.map((w) => <th scope="col" key={w.week_of}>{day(w.week_of)}{w.in_progress ? ' (now)' : ''}</th>)}</tr></thead>
          <tbody>
            {STEPS.map((s, i) => {
              const prev = i > 0 && STEPS[i - 1]!.of === s.of ? STEPS[i - 1]! : null;
              return (
                <tr key={s.key}>
                  <th scope="row">{s.label}</th>
                  {d.weeks.map((w) => {
                    const n = s.get(w);
                    const p = prev ? share(prev.get(w), n) : null;
                    return <td key={w.week_of}>{num(n)}{p != null ? <span className="fn-pct">{p}%</span> : null}</td>;
                  })}
                </tr>
              );
            })}
            <tr><th scope="row">Lost (declined, expired, cancelled)</th>{d.weeks.map((w) => <td key={w.week_of} className="fn-gap">{num(w.lost)}</td>)}</tr>
            <tr><th scope="row">Still open</th>{d.weeks.map((w) => <td key={w.week_of} className="fn-gap">{num(w.open)}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="fn-note">Price shown and form started come from visit events, which are kept for a limited time; older weeks show n/a.</p>
    </>
  );
}
