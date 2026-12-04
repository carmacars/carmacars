// The words of a deal page (REQ-669, migration 5823), from the promo's own row only. Pure: the unit test and the page read it.
export interface Deal {
  slug: string; name: string; kind: 'holiday' | 'sale' | 'event'; offer: string; status: 'scheduled' | 'live';
  starts_on: string | null; until: string | null; email_on: string | null; ends_on: string; code: string | null;
  reward_cents: number | null; event: { venue: string; city: string } | null;
}

export const dealDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const dollars = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: c % 100 ? 2 : 0 })}`;

/** The words of a deal page. Pure: the unit test reads it. */
export function dealCopy(x: Deal, brand: string) {
  const from = x.status === 'live' ? null : x.email_on ?? x.starts_on;
  const how = x.code ? `Use code ${x.code} on the request form until ${dealDay(x.ends_on)}.` : `The code opens ${from ? `on ${dealDay(from)}` : 'soon'} and works until ${dealDay(x.ends_on)}.`;
  const title = `${x.name} Car Rental Deal: ${x.offer}`.slice(0, 70);
  const lead = [
    `${brand} ${x.name.toLowerCase()} offer: ${x.offer}. ${how}`,
    `Delivered to your address, a hotel or the airport across the GTA, or picked up in Toronto. Send a request with no payment: we confirm the car and the full price before you pay.`
  ];
  const faq = [
    { question: `What is the ${brand} ${x.name.toLowerCase()} deal?`, answer: `${x.offer}, on any car. ${how}` },
    { question: 'How do I use the code?', answer: 'Enter it on the request form when you choose your car and dates. The discount shows in the price before you pay.' },
    { question: 'When does it end?', answer: `The code works until ${dealDay(x.ends_on)}, Toronto time.` },
    ...(x.reward_cents ? [{ question: 'Is there a reward for members?', answer: `Yes. Every ${brand} renter account gets a ${dollars(x.reward_cents)} reward for this promo. Sign in and open Rewards to see it.` }] : [])
  ];
  return { title, h1: `${x.name}: ${x.offer}`, description: `${x.name} at ${brand}: ${x.offer} until ${dealDay(x.ends_on)}. Car rental in Toronto and the GTA, delivered or picked up. Request with no payment.`.slice(0, 165), lead, faq };
}

