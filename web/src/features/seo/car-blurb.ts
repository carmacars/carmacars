// The short text at the top of a car's page, written by code (REQ-934, REQ-1317): what kind of car it is (from its body, its
// seats and its make), then three short sentences from separate lists. A two-seater never gets a family's words, an SUV is
// never called a sedan, and a car whose body is unknown gets words that fit any car. Pure: the unit tests run it directly.
import { carShown } from '../vin/car-identity.ts';

export interface BlurbCar { make?: string; model?: string; trim?: string | null; colour?: string | null; seats?: number | null; body_style?: string | null; fuel?: string | null; drivetrain?: string | null }
type Kind = 'electric' | 'open' | 'sports' | 'coupe' | 'pickup' | 'van' | 'suv7' | 'suvlux' | 'suv' | 'hatch' | 'sedanlux' | 'sedan' | 'any';

export const LUXURY_MAKE = /^(acura|alfa romeo|aston martin|audi|bentley|bmw|cadillac|ferrari|genesis|infiniti|jaguar|lamborghini|land rover|lexus|lincoln|lotus|maserati|mclaren|mercedes-benz|mercedes|polestar|porsche|rolls-royce|tesla|volvo|lucid|rivian)$/i;
const NUM_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
/** The seats of a car in words, for the plain blurbs ("room for five"). */
export const seatsWord = (n: unknown) => (typeof n === 'number' && n >= 0 && n < NUM_WORDS.length ? NUM_WORDS[n]! : String(n ?? ''));

/** The kind of car the words are for. */
export function blurbKind(c: BlurbCar): Kind {
  const b = (c.body_style ?? '').toLowerCase(), seats = c.seats ?? 0, lux = LUXURY_MAKE.test(c.make ?? '');
  if (/convertible|cabrio|roadster|spyder|spider|volante|drophead/.test(`${b} ${(c.trim ?? '').toLowerCase()}`)) return 'open';
  if (/electric/i.test(c.fuel ?? '')) return 'electric';
  if (/suv|sport utility|crossover/.test(b)) return seats >= 7 ? 'suv7' : lux ? 'suvlux' : 'suv';
  if (/pick.?up|truck/.test(b)) return 'pickup';
  if (/van|mpv/.test(b)) return 'van';
  if (seats > 0 && seats <= 2) return 'sports';
  if (/coupe/.test(b)) return 'coupe';
  if (/hatch|wagon|liftback/.test(b)) return 'hatch';
  if (/sedan|saloon/.test(b)) return lux ? 'sedanlux' : 'sedan';
  return seats >= 7 ? 'suv7' : 'any';
}

// {s} is the seats in words, {S} the same at the start of a sentence; without a seat count {s} reads "everyone" and a line with {S} is left out
const TRUNK = ['Room for {s} and a proper trunk.', 'Seats for {s}, with the luggage out of sight.', '{S} seats and space for the airport bags.', 'It carries {s} in comfort, bags included.', 'Room for {s}, coats and cases too.'];
const TAILGATE = ['Room for {s}, with a wide tailgate for the bags.', 'Seats for {s}, with the shopping behind them.', '{S} seats, and space for strollers and hockey bags.', 'It takes {s} and a weekend of luggage.', 'Space for {s} and the cooler.', 'Room for {s} and whatever they pack.'];
const LISTS: Record<Kind, [string[], string[], string[]]> = {
  sports: [
    ['Low to the ground and built around the driver.', 'A car you plan the day around.', 'The kind of car people ask about at the lights.', 'A sports car first and everything else second.', 'Made for a clear road and a good playlist.', 'Book this one when the drive itself is the plan.'],
    ['Two seats and space for a small overnight bag.', 'Two seats, so bring your favourite passenger.', 'A seat for you and one for company.', 'Room for two, with soft bags up front or behind.', 'Two seats, a low roof and a clear view of the road.'],
    ['For a birthday, an anniversary or a quiet Sunday.', 'Good for a wedding weekend or a drive up to Muskoka.', 'Book it for a date, a photo shoot or a day off.', 'Take it out early on a Saturday, when the roads are clear.', 'A weekend is about the right length to enjoy it.', 'Good for a night downtown and the long way back.']],
  open: [
    ['Roof down along the lakeshore, roof up for the drive home.', 'Open air when the sun is out, a closed roof for the highway.', 'A warm evening and a folding roof go well together.', 'Fold the roof and take the long way home.', 'Made for patio season.', 'Sun on the dash and the lake on one side.'],
    ['Room for {s}, with the roof up or down.', '{S} seats and space for light bags.', 'Seats for {s} and a trunk for a weekend of light packing.', 'It carries {s}, plus a small bag each.', 'There is space for {s} and a picnic.'],
    ['For a birthday, a date or a cottage weekend.', 'Good for Prince Edward County or a slow drive by the lake.', 'Book it for a summer Saturday or an anniversary.', 'Nice for wedding photos and the drive between them.', 'A day trip to Niagara is a good place to start.', 'Keep it for a long weekend and pick a different road each day.']],
  coupe: [
    ['A low seat and a long door.', 'A coupe with a bit of life in the steering.', 'Sits low and feels planted on the highway.', 'The coupe for people who like driving.', 'A sharp shape that still handles a normal week.', 'Low, neat and quick to answer the wheel.'],
    ['Room for {s}, with the best seats up front.', '{S} seats and a trunk that takes the weekend bags.', 'Seats for {s} and space for the luggage.', 'It carries {s}, and the front pair get the view.', 'The back seats suit shorter trips, and the trunk takes the bags.'],
    ['Good for date night, or just a nicer commute.', 'For a weekend in Collingwood or dinner downtown.', 'Take it for a birthday, a wedding or a long drive.', 'It suits a workday and the Saturday after it.', 'Book it for a weekend and pick a road with corners.', 'A good way to mark a promotion or an anniversary.']],
  suvlux: [
    ['High seat, soft ride, quiet cabin.', 'Comfort first, with the height of an SUV.', 'Looks right outside a hotel or a hockey rink.', 'You sit up high, and the city feels calmer.', 'An SUV for arriving relaxed.', 'Smart enough for work, tough enough for the cottage road.'],
    ['Room for {s}, with a wide tailgate for the bags.', 'Seats for {s}, with the luggage behind them.', '{S} seats and space for a long weekend of packing.', 'It takes {s} and their cases.', 'Room for {s} and whatever they pack.'],
    ['Good for a client dinner or a weekend in Muskoka.', 'For a wedding, a business trip or a few days away.', 'Book it for a long weekend or a big night downtown.', 'It suits a week of meetings and a Saturday up north.', 'Nice for visitors, airport pickups and long drives.', 'Take it to Blue Mountain or just to brunch.']],
  suv: [
    ['You sit up high and see over the traffic.', 'A high seat and easy doors for kids and bags.', 'A useful size for the city and the cottage road.', 'Easy to load, easy to park, easy to live with.', 'Sits high and rides softly over the potholes.', 'The practical one, for days with a long list.'],
    TAILGATE,
    ['Good for a ski day at Blue Mountain or a run to the airport.', 'For cottage weekends, school runs and family visits.', 'Book it for a family trip or a month of errands.', 'Handy when guests are in town.', 'It suits a week of work and a weekend away.', 'Take it to the lake, the rink or the garden centre.']],
  suv7: [
    ['Everybody in one car.', 'The whole family and one set of keys.', 'A big SUV for big plans.', 'Plenty of seats and a high view of the road.', 'Made for groups that travel together.'],
    ['Room for {s}, grandparents included.', 'Seats for {s}, and a wide tailgate for the bags.', 'It takes {s} to the airport in one trip.', '{S} seats, so the whole group rides together.', 'Space for {s} and their hockey gear.'],
    ['For a tournament, a cottage run or the airport.', 'Good for a wedding party or a family reunion.', 'Book it when relatives land at Pearson.', 'Handy for camps, road trips and long weekends.', 'It suits a ski week as well as a Sunday lunch.']],
  sedanlux: [
    ['A quiet cabin and a calm ride.', 'Smart enough for a client, easy enough for every day.', 'Comfortable from the first minute on the highway.', 'Makes a long drive feel shorter.', 'Dressed for dinner, fine for Monday too.', 'Settled at speed and easy in town.', 'The comfortable way across the city.'],
    TRUNK,
    ['Good for business trips, weddings and nights out.', 'For a week of meetings or a weekend in Montreal.', 'Book it for an airport pickup or an anniversary dinner.', 'It suits a working day and a special evening.', 'Handy for visitors you want to look after.', 'Take it to Ottawa and arrive fresh.', 'Good for one evening or a whole month.']],
  sedan: [
    ['Simple to drive and simple to park.', 'An easy car for a busy week.', 'A sensible choice that does the job well.', 'Gets through city traffic without drama.', 'Small enough for downtown, settled on the highway.', 'Get in, set the mirrors and go.'],
    ['Room for {s}, and a trunk for the groceries.', 'Seats for {s}, with the bags out of sight.', '{S} seats and a trunk for the airport cases.', 'It carries {s} and a week of shopping.', 'Space for {s} and their bags.'],
    ['Good for commuting, errands and family visits.', 'For a work week, a road trip or a month between cars.', 'Book it while yours is in the shop.', 'Handy for airport runs and weekend plans.', 'A good pick for a few days or a few weeks.', 'It suits a new job, a new city or a short stay.']],
  hatch: [
    ['Short outside, roomy inside.', 'Easy to park, with a wide opening at the back.', 'The small car that swallows the big shop.'],
    ['Room for {s}, and the back opens wide for bags.', 'Seats for {s}, with the groceries behind them.', '{S} seats and space for a stroller.'],
    ['Good for errands, school runs and airport trips.', 'For a work week or a weekend out of the city.', 'Handy for city streets and tight garages.']],
  pickup: [
    ['An open box and seats for the crew.', 'The truck for the jobs a car leaves behind.', 'Load it up and go.', 'A working truck that is easy to drive.'],
    ['Room for {s} in the cab, lumber in the box.', 'Seats for {s}, with the tools behind.', '{S} seats and an open bed.'],
    ['For moving day, a hardware run or a load of firewood.', 'Good for yard work, a new couch or a trip to the dump.', 'Book it for a move or a weekend build.', 'Handy for a job site or a cottage opening.']],
  van: [
    ['The airport run with everybody in one car.', 'Easy doors, a flat floor and lots of space.', 'Made for groups and their luggage.'],
    ['Room for {s} and their bags.', 'Seats for {s}, with the cases behind.', 'It takes {s} in one trip.'],
    ['For family visits, tournaments and cottage weekends.', 'Good for a wedding party or a team.', 'Book it when relatives land at Pearson.']],
  electric: [
    ['Electric and quiet, with power the moment you press the pedal.', 'An electric car that is easy to get used to.', 'Charge it overnight and wake up to a full battery.', 'Smooth, quiet and free of gas stations.'],
    ['Room for {s} and their bags.', 'Seats for {s}, with the luggage out of sight.', '{S} seats and space for a weekend of packing.'],
    ['Return it with the charge you left with, and that is the whole fuel policy.', 'Good for a commute, or to try electric before you buy.', 'For a week in the city or a drive up to the cottage.', 'Book it for a few days and see how it fits your week.']],
  any: [
    ['Easy to drive and comfortable for the day.', 'Ready for the city and the highway.', 'A comfortable way to get around Toronto.', 'At home downtown and on a long drive.'],
    ['Room for {s} and their bags.', 'Seats for {s}, with space for the luggage.', '{S} seats and room for a weekend of packing.', 'It carries {s} and the shopping.'],
    ['Good for a work week or a weekend away.', 'For errands, visits and a drive out of town.', 'Book it for a day, a week or a month.', 'Handy for airport trips and family plans.']]
};

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** "The Mercedes-Benz GLC43 AMG Coupe in black": each part of the name once, and the colour only when the name has none. */
function lead(c: BlurbCar): string {
  const model = (c.model ?? '').trim();
  let trim = (c.trim ?? '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  const colour = (c.colour ?? '').trim().toLowerCase();
  if (colour && ` ${trim.toLowerCase()}`.endsWith(` ${colour}`)) trim = trim.slice(0, -colour.length).trim();
  const last = model.split(' ').pop() ?? '';
  if (last && trim.toLowerCase().startsWith(`${last.toLowerCase()} `)) trim = trim.slice(last.length + 1);
  const first = trim.split(' ')[0] ?? '';
  const name = [c.make, model && key(first).startsWith(key(model)) && !model.includes(' ') ? '' : model, trim].filter(Boolean).join(' ');
  return `The ${name}${colour && !name.toLowerCase().split(' ').includes(colour) ? ` in ${colour}` : ''}.`;
}

/** The three lists of a car. A coupe with no seat count may be a two-seater: nothing is said about its seats. */
const NO_SEATS = ['There is space for light bags.', 'The trunk takes a weekend bag each.', 'Pack light and it all fits.', 'Soft bags fit best.'];
const listsOf = (c: BlurbCar): [string[], string[], string[]] => {
  const kind = blurbKind(c), [a, b, d] = LISTS[kind];
  return [a, c.seats ? b : kind === 'coupe' ? NO_SEATS : b.filter((x) => !x.includes('{S}')), d];
};
const shown = (f: BlurbCar): BlurbCar => carShown({ ...f, make: f.make ?? '', model: f.model ?? '' });

/** How many different texts a car has. */
export const blurbCount = (f: BlurbCar): number => listsOf(shown(f)).reduce((n, l) => n * l.length, 1);
/** The n-th text of a car, each n below blurbCount another one. The first ones share no sentence, so cars of one model read differently. */
export function carBlurb(facts: BlurbCar, n = 0, withLead = true): string {
  const c = shown(facts);
  const [a, b, d] = listsOf(c);
  const s = c.seats ? seatsWord(c.seats) : 'everyone';
  // each car starts at its own place in the lists
  let h = 0;
  for (const ch of `${c.make} ${c.model} ${c.trim ?? ''} ${c.colour ?? ''}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const i = n % a.length, turn = Math.floor(n / a.length), t = turn % b.length, deep = Math.floor(turn / b.length);
  const text = [a[(h + i) % a.length]!, b[((h >>> 5) + i + t) % b.length]!, d[((h >>> 10) + i + t + deep) % d.length]!]
    .join(' ').replace(/\{s\}/g, s).replace(/\{S\}/g, s.charAt(0).toUpperCase() + s.slice(1));
  return withLead ? `${lead(c)} ${text}` : text;
}
