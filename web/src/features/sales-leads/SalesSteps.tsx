// REQ-568 (Dec 2): the salesperson's steps, and that the job ends only when the payment is collected. The rules behind each
// step are the database's (migration 5770): claim first (REQ-562), the claim windows (REQ-581), a call before the offer (REQ-583).
export const SALES_STEPS: Array<[string, string]> = [
  ['Claim the lead', 'Other salespeople do not see it while you hold it: a renter lead for 15 minutes, an owner lead for a day. Each call, text, email, note or visit to its page adds time.'],
  ['Call them', 'You can send an offer after one call that connects, or after two calls.'],
  ['Send the offer', 'Price it, send it and tell them it is on its way.'],
  ['Follow up until they pay', 'Your job is not done until the payment is collected.']
];

export function SalesSteps() {
  return (
    <section className="va-section pu-panel" aria-labelledby="sales-steps-h" data-testid="sales-steps">
      <div className="va-section__head"><h2 className="va-section__title" id="sales-steps-h">Your steps for every lead</h2></div>
      <ol className="stack small" style={{ margin: 0, paddingLeft: 'var(--s-4)' }}>
        {SALES_STEPS.map(([k, v]) => <li key={k}><b>{k}.</b> {v}</li>)}
      </ol>
    </section>
  );
}
