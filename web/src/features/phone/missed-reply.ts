// REQ-1357: the reply to a missed call or a voicemail, in plain code. What the caller wants comes from the voicemail's words, what we
// say comes from our own records (the booking the database gives), never from the caller's word on a payment, a price or a date.
// What the rules do not know goes to the FAQ and the assistant (server/missed-calls.ts), then to a person. Pure: rules.test.ts.

export interface MissedBooking { number: string; status: string; car: string | null; pickup: string | null; return: string | null; pickup_today: boolean; return_today: boolean }
/** hold: why nothing may be written to them (an insurer, an owner, opted out); calls: how often they tried in the last two hours; heard: what
 *  the caller said on a call picked up while nobody on our side spoke. */
export interface MissedCall { id: string; claim: string; hold: string | null; calls: number; name: string | null; voicemail: string | null; heard?: string | null; texted: boolean; booking: MissedBooking | null }
/** answer null and ask true: the FAQ and the assistant may try. person: somebody has to call back; urgent: now; callBack: they asked for a
 *  call, so a person stays on it whatever the FAQ or the assistant answers. */
export interface MissedPlan { topic: string; answer: string | null; ask: boolean; person: boolean; urgent: boolean; callBack: boolean; why: string | null }

const RULES: Array<[string, RegExp]> = [
  ['spam', /\b(press (one|two|\d)|google (business )?(listing|verification)|business (loan|funding)|merchant (services|cash)|seo (services|expert)|duct cleaning|warranty department)\b/i],
  ['payment', /\b(my (card|payment|deposit|invoice|receipt|refund)|(the|a|this|that|my) (payment|refund|charge)|paid|(sent|send|did|do|made|make|took|double|over) ?(the |an? |my )?(payment|e-?transfer|deposit|charge\w*)|e-?transfer(red)?|refund(ed)?|charged|declined|ticket|toll|fine)\b/i],
  ['complaint', /\b(complain\w*|unacceptable|terrible|lawyer|scam|ridiculous|manager)\b/i],
  ['change', /\b(cancel\w*|extend\w*|extension|longer|another (day|week)|extra (day|week)|change (my|the)|reschedul\w*|earlier|running late|be late|late)\b/i],
  ['handover', /\b(pick(ing)?[ -]?(it |the car |my car )?up|drop(ping)?[ -]?(it |the car )?off|return(ing)?(?! (your|a|the|my)? ?(missed )?(phone )?call)|keys?|key ?box|locked|here (now|waiting)|(i'?m|we'?re|i am) (here|outside)|nobody|no one|waiting (outside|here|for)|where (are you|is the car)|what time|address|deliver\w*)\b/i],
  ['job', /\b(job|hiring|interview|resume|position|applied|work for you)\b/i],
  ['owner', /\b(list(ing)? my (car|vehicle)|put my (car|vehicle)|rent(ing)? (out )?my (car|vehicle)|rent out with you|rent it out|own a (car|fleet)|pay (the )?owners?|car owner)\b/i],
  ['rent', /\b(rent(al|ing)?|book(ing)?|reserv\w+|available|availability|price|prices|quote|how much|rates?|need a (car|van|truck|suv)|looking for a)\b/i]
];
const ACCIDENT = /\b(accident|crash(ed)?|collision|(on|caught) fire|smoking|police|towed|tow truck|broke(n)? down|break ?down|flat|(tire|tyre) (blew|burst|popped)|blew out|(wo|do|does|did|is|are)(n'?t| not) start(ing)?|dead battery|battery (is |was )?dead|warning light|stolen|hurt|injur(y|ed)|(check )?engine light|hit (me|us|my|the car|your car|a (pole|car|curb|wall|deer|person|tree))|damaged|side of the (road|highway))\b/i;
/** They say they are the insurer. */
const IS_INSURER = /\b((an?|the|your) (claims? )?(adjuster|examiner|appraiser) (with|from|at|for)|(claims?|rental) (department|representative|specialist|examiner) (at|with|from|here|calling)|(this is|i'?m|i am|calling|call|name is [\w ]{1,40}) (from|with|at) [\w ]{0,40}insurance|(this is|calling from) (the )?claims?( department)?)\b/i;
/** Words an insurer and a renter both use: from a number we do not know, it may be an insurer. */
const INSURER_WORDS = /\b(adjuster|claims? (department|number|representative|specialist)|insurance (company|claims?)|rental authorization|insured)\b/i;
/** Somebody books for a client: an insurer or a body shop we do not know yet. */
const FOR_CLIENT = /\b(for|with) (a|an|our|my|one of our) (client|insured|policy ?holder|claimant)\b/i;
const NO_TEXT = /\b(do ?n[o']?t|do not|stop|never) (call(ing)?( me| us)? (or|and|nor) )?text(ing)?\b/i;
/** They stand at the car or the office and cannot go on. */
const WAITING = /\b((i'?m|we'?re|i am|we are|been) (here|outside|waiting)|nobody|no one|locked out|won'?t open|can'?t (open|find)|key ?box)\b/i;
/** The car is not ours: they were in an accident and need one to rent. */
const NEEDS_CAR = /\b(need|looking for|want|rent) (to rent )?(a |an )?(rental|replacement|car|suv|van|truck|vehicle)\b/i;
const CALL_BACK = /(?<!\b(they|people|friends|everybody|everyone) )\bcall (me|us)\b|(?<!\b((i|we)('?ll| will| can| could| might| may| should|'?d| would|'?m going to|'?m gonna)( just| try to| try and| have to)?|let me) )\bcall ?back\b|\b(return my call|give (me|us) (a |an )?(call|ring|call ?back))\b/i;
const NO_NEED = /\b(no (need|reason)|not necessary|(do ?n'?t|do not) (need|have)) (for you )?to call( me| us)?( back)?\b/gi;
/** Not "you don't call me back", which is a complaint, nor "if I don't call by five". "Don't call me, text me" still gets its text. */
const NO_CALL = /(^\W*not|(?<!\b(i|we|he|she|(?<!\b(told|asked) )(you|you guys)|they|people|can'?t|cannot|won'?t|couldn'?t|didn'?t) )\b(do ?n[o']?t|do not|never|stop|quit)) call(ing)?\b/i;
const URGENT = /\b(urgent(ly)?|emergency)\b/i;
const NOT_URGENT = /\b(not|isn'?t|nothing|no|never)( (that|very|really|so|super|an?|any|all))* (urgent(ly)?|emergency)\b|\bemergency (brakes?|exit|contacts?|kit|number)\b/gi;
const isUrgent = (v: string) => URGENT.test(v.replace(NOT_URGENT, ' '));
const wantsCall = (v: string) => !NO_CALL.test(v) && (CALL_BACK.test(v.replace(NO_NEED, ' ')) || isUrgent(v));
/** What the caller said, on the voicemail or to a call nobody spoke in. */
export const wordsOf = (c: Pick<MissedCall, 'voicemail' | 'heard'>) => (c.voicemail ?? c.heard ?? '').replace(/[\u2018\u2019]/g, "'");
/** They said when: we do not ask for the dates again. */
const SAID_WHEN = /\b(today|tonight|tomorrow|weekend|(mon|tues|wednes|thurs|fri|satur|sun)day|january|february|april|june|july|august|september|october|november|december|(twenty|thirty)[ -]?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)|\d{1,2}(st|nd|rd|th))\b/i;
const STUCK = /\b(stuck|still waiting|next step|did ?n[o']?t (go|work)|does ?n[o']?t (go|work)|not (going|working)|won'?t (go|work)|can'?t|cannot|unable|declined|error|at the car)\b/i;
export function topicOf(voicemail: string, b: MissedBooking | null = null): string {
  if (IS_INSURER.test(voicemail) || (!b && (INSURER_WORDS.test(voicemail) || FOR_CLIENT.test(voicemail)))) return 'insurer';
  if (ACCIDENT.test(voicemail) && (b?.status === 'on_rent' || !NEEDS_CAR.test(voicemail))) return 'accident';
  return RULES.find(([, re]) => re.test(voicemail))?.[0] ?? 'other';
}

const LIVE = new Set(['on_rent', 'confirmed']);
function aboutBooking(b: MissedBooking): string {
  const car = b.car ? ` (${b.car})` : '';
  if (b.status === 'on_rent') return `Your booking ${b.number}${car} is due back ${b.return}.`;
  if (b.status === 'confirmed') return `Your booking ${b.number}${car} has its pickup ${b.pickup}.`;
  return `We have your request ${b.number}${car} for ${b.pickup}.`;
}
/** The words around an answer: the caller's first name when it is one, who is writing, and where to go on. */
export function dress(c: Pick<MissedCall, 'name' | 'voicemail'>, body: string): string {
  const n = (c.name ?? '').trim();
  const hi = /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'-]{1,20}$/.test(n) ? `Hi ${n[0]!.toUpperCase()}${n.slice(1)}` : 'Hi';
  const max = 480;
  const start = `${hi}, this is the CarmaCars assistant. ${c.voicemail ? 'We got your voicemail.' : 'Sorry we missed your call.'} `;
  let b = body.replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s+/g, ' ').trim();
  if (start.length + b.length > max) b = `${b.slice(0, max - start.length - 3).replace(/\s+\S*$/, '')}...`;
  return start + b;
}

/** The reply, or none. What the caller needs is told to a person also when nothing may be written to them. */
export function planReply(c: MissedCall): MissedPlan {
  const words = wordsOf(c);
  let p = plan(c, words);
  if (isUrgent(words) && !['spam', 'job', 'owner'].includes(p.topic)) p = { ...p, person: true, urgent: true, why: ['They say it is urgent', p.why].filter(Boolean).join('. ') };
  // a third try in two hours is somebody who needs us now
  if (c.calls >= 3 && p.topic !== 'spam') p = { ...p, person: true, urgent: true, why: [`They called ${c.calls} times`, p.why].filter(Boolean).join('. ') };
  // nobody hears a silent call again: what was said goes with the task
  if (!c.voicemail && words && p.topic !== 'none') p = { ...p, why: `${p.why ? `${p.why}. ` : ''}They said: "${words.slice(0, 160)}"` };
  const hold = c.hold ?? (NO_TEXT.test(words) ? 'they asked for no text'
    : NO_CALL.test(words) && p.topic !== 'accident' && !/\btext\b/i.test(words) ? 'they asked us not to call' : null);
  return hold ? { ...p, answer: null, ask: false, person: p.person || !!c.voicemail || (!!words && p.topic !== 'none'), why: [`Nothing automatic was sent: ${hold}`, p.why].filter(Boolean).join('. ') } : p;
}
/** The plan once the FAQ or the assistant answered: a person stays on it when the caller asked for one, or needs one now. */
export function withAnswer(c: MissedCall, p: MissedPlan, answer: string): MissedPlan {
  const person = p.callBack || p.urgent;
  return { ...p, answer: dress(c, `${p.callBack ? 'A person on our team will call you back. ' : ''}${answer} Reply here if you need anything else.`), person, why: person ? p.why : null };
}
function plan(c: MissedCall, vm: string): MissedPlan {
  const b = c.booking, today = !!b && (b.pickup_today || b.return_today);
  const callBack = wantsCall(vm), called = callBack ? 'A person on our team will call you back. ' : '';
  let topic = !vm ? 'none' : c.hold === 'an insurance company' ? 'insurer' : topicOf(vm, b);
  // "Hello? Hello?" to a silent line says no more than a missed call
  if (!c.voicemail && topic === 'other' && !callBack && !NO_CALL.test(vm)) topic = 'none';
  // a pickup or a return today is what matters, whatever else the words sound like
  if (today && ['spam', 'job', 'owner'].includes(topic)) topic = 'other';
  const say = (body: string | null, o: Partial<MissedPlan> = {}): MissedPlan => ({ topic, answer: body ? dress(c, body) : null, ask: false, person: false, urgent: false, callBack, why: null, ...o });
  const day = b?.pickup_today ? 'Their pickup is today' : b?.return_today ? 'Their return is due' : null;
  const facts = b ? `${aboutBooking(b)} ` : '';
  const back = NO_CALL.test(vm) || (!callBack && vm.search(NO_NEED) >= 0) ? 'get back to you' : 'call you back';
  const soon = today ? `A person on our team has been told and will ${back} as soon as they can.` : `A person on our team will ${back}.`;
  switch (topic) {
    case 'spam': return say(null, { why: 'a sales or machine call' });
    // nothing automatic is sent to an insurance company
    case 'insurer': return say(null, { person: true, urgent: today || (ACCIDENT.test(vm) && !c.hold && !IS_INSURER.test(vm)), why: 'The voicemail is about an insurance claim, so nothing automatic was sent' });
    case 'accident': return say('If anyone is hurt or in danger, call 911 first. A person on our team has been told and will call you back as soon as they can. Reply here with where you are and what happened.',
      { person: true, urgent: true, why: 'An accident, a breakdown or the police' });
    case 'payment': return say(`${facts}A person on our team will check the payment on our side and get back to you. If you have a confirmation or a screenshot, you can reply with it here.`,
      { person: true, urgent: today || STUCK.test(vm), why: [STUCK.test(vm) ? 'A payment that is stuck' : 'A payment question', day].filter(Boolean).join('. ') });
    case 'complaint': return say(`We are sorry about this. ${soon}`, { person: true, urgent: today, why: 'A complaint' });
    case 'change': if (/\bcancel/i.test(vm)) return say(`${facts}A person on our team will get back to you about cancelling. ${b ? '' : 'Reply here with your booking number.'}`, { person: true, urgent: today, why: ['They want to cancel', day].filter(Boolean).join('. ') });
      return say(b ? `${facts}A person has to confirm any change. Reply here with the new day and time you need and we will get back to you.` : `Reply here with your booking number and what you would like to change. ${soon}`,
      { person: true, urgent: today, why: day ? `They want to change something. ${day}` : 'They want to change something' });
    case 'handover': if (b && LIVE.has(b.status)) return say(`${facts}${soon}`, { person: true, urgent: today || WAITING.test(vm), why: day ?? 'About a pickup or a return' });
      return say(b ? `${facts}${soon}` : `Reply here with your booking number if you have one. ${soon}`, { ask: !b, person: true, urgent: !b && /\b(outside|here now|waiting)\b/i.test(vm), why: b ? 'About a pickup or a return' : 'About a pickup or a return, and we found no booking for this number' });
    case 'job': return say('Our open positions are at carmacars.ca/careers, and you can apply there in a few minutes.');
    case 'owner': return say(`${called}You can see what your car could earn and list it at carmacars.ca/list-your-car. Reply here with the year, make and model if you have a question first.`,
      { person: callBack, why: callBack ? 'They want to list a car and asked for a call' : null });
    // a new renter's question may have an answer in the FAQ or from the assistant; without one, this is where to look
    case 'rent': if (b) return say(`${facts}${soon}`, { person: true, urgent: today, why: day ?? 'About their booking' });
      return say(`${called}You can see every car, with its price for your dates, at carmacars.ca/cars and send a booking request there. Or reply here with ${SAID_WHEN.test(vm) ? '' : 'your dates and '}the kind of car you need.`,
        { ask: true, person: callBack, why: callBack ? 'They want to rent a car and asked for a call' : null });
    case 'none':
      if (today) return say(`${facts}Reply here with what you need. A person on our team has been told and will call you back as soon as they can.`, { person: true, urgent: true, why: day });
      if (b) return say(`${facts}Is it about that? Reply here with what you need and we will get back to you.`);
      // the phone line's own "Sorry we missed your call" text says as much as we know
      return c.texted ? say(null, { why: 'the phone line texted them already' }) : say('How can we help? Reply here, or see every car and its price at carmacars.ca/cars.');
    // a renter's own case is a person's: the FAQ and the assistant answer new callers only
    // nor is "please call me back", which asks nothing
    default: return say(`${facts}${soon}`, { ask: !b && !callBack, person: true, urgent: today, why: day ?? (callBack ? 'They asked for a call' : 'The voicemail did not match a rule') });
  }
}
