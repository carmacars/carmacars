import type { Run } from './model.ts';
import { JOB_RUNS } from './runs-job.ts';

// REQ-786: the practice runs, one for each job a role does every day. Each copies its real screen: the labels and the
// order of web/src files named in `labels`, the steps of the Guide me flow of the same job (features/guide-me/flows). The
// customer, car and money are samples; the person types and picks as on the real page, and a wrong pick says why.
// A run is required for every path it lists (migration seed academy_practice_runs: the same codes and paths, practice.test.ts).

const RENTER: Array<[string, string]> = [['Name', 'Sam Practice'], ['Mobile', '(555) 010-0142'], ['Email', 'sam@example.com'], ['Date of birth', '1994-03-08']];
const CARS = ['2022 Honda Civic · Not available · booked Saturday', '2023 Toyota Corolla · Available for these dates.', '2024 Kia Carnival · Available for these dates.'];
const NOT_FREE = 'This car is not available for these dates. Each car says whether it is available: choose one that is.';
const COVER = ['Option 1: their own car insurance', 'Option 2: their credit card', 'Option 3: our Protection Plan'];
const SHOTS = ['Front, plate showing', 'Front left', 'Rear left', 'Rear, plate showing', 'Rear right', 'Front right', 'Dashboard: odometer and fuel', 'Interior, front seats'];

const SCREEN_RUNS: Run[] = [
  {
    code: 'offer', title: 'Send an offer', role: 'Customer service', real: '/staff/offers/new',
    blurb: 'A customer calls for a car. Find or add them, choose the dates, the car and the coverage, then send the offer.',
    paths: ['cs', 'sales_in_person', 'sales_remote'],
    guides: ['offer-composer', 'offer-renter', 'offer-dates', 'offer-car', 'offer-places', 'offer-coverage', 'offer-choice', 'offer-send'],
    labels: [['features/offers/OfferComposer.tsx', 'Not on file'], ['features/offers/OfferComposer.tsx', 'Full legal name'], ['features/offers/OfferComposer.tsx', 'Which car'],
      ['features/offers/OfferComposer.tsx', 'At our location'], ['features/offers/OfferComposer.tsx', 'We deliver it to them'], ['features/offers/OfferComposer.tsx', 'How damage is covered'],
      ['features/offers/OfferComposer.tsx', 'Book it now (no renter approval)'], ['features/offers/OfferComposer.tsx', 'Discard the draft'], ['features/offers/OfferComposer.tsx', 'Send the offer'],
      ['app/staff/offers/new/page.tsx', 'I sourced this client'], ['app/staff/offers/new/page.tsx', 'Entered for CarmaCars'], ['features/supply/ManualRentalForm.tsx', 'Add a rental']],
    steps: [
      { id: 'open', at: '/staff/requests', heading: 'Requests and offers', say: 'A customer calls the main line and wants a car this weekend. They have not sent a request and have not paid. Open Send an offer.',
        widgets: [], buttons: [{ label: 'Send an offer', right: true, tone: 'primary' },
          { label: 'Add a rental', why: 'Add a rental is for a rental already agreed and paid. This customer has not agreed yet: send an offer.' },
          { label: 'Turn into offer · a request on the list', why: 'Turn into offer on a row answers that renter\'s request. This customer has no request.' }] },
      { id: 'renter', at: '/staff/offers/new', heading: 'Who is renting and when', say: 'Search finds nobody, so press Not on file? Add a new customer and type their details exactly as they give them.',
        widgets: [{ kind: 'info', heading: 'The customer on the phone', rows: RENTER },
          { kind: 'text', id: 'name', label: 'Full legal name', expect: 'Sam Practice', hint: 'Type the full legal name: Sam Practice.' },
          { kind: 'text', id: 'mobile', label: 'Mobile', expect: '5550100142', hint: 'Type the mobile number the customer gave.' },
          { kind: 'text', id: 'email', label: 'Email', expect: 'sam@example.com', hint: 'Type the email the customer gave: the offer link goes there.' },
          { kind: 'text', id: 'dob', label: 'Date of birth', type: 'date', expect: '1994-03-08', hint: 'Enter the date of birth: it decides the young driver fee.' }], buttons: [] },
      { id: 'dates', at: '/staff/offers/new', heading: 'Pickup and return', say: 'Set when they pick up and return the car.',
        widgets: [{ kind: 'dates', id: 'when', from: 'Pickup', to: 'Return', hint: 'Set a pickup and a return after it.' }], buttons: [] },
      { id: 'car', at: '/staff/offers/new', heading: 'Which car', say: 'Choose the car. Each car says whether it is available for these dates. The customer wants a small car.',
        widgets: [{ kind: 'choice', id: 'car', label: 'Which car', options: CARS, answer: 1, why: { 0: NOT_FREE, 2: 'Available, but the customer asked for a small car. Offer what they asked for.' }, hint: 'Choose the small car that is available.' }], buttons: [] },
      { id: 'places', at: '/staff/offers/new', heading: 'Where they pick up and return', say: 'Pickup and return are at our location unless you deliver or collect the car. A delivery fee is added for you.',
        widgets: [{ kind: 'info', heading: 'The customer said', rows: [['Pickup', 'I will come to you'], ['Return', 'Same place']] },
          { kind: 'choice', id: 'place', label: 'They pick up the car', options: ['At our location', 'We deliver it to them', 'At an airport'], answer: 0, why: { 1: 'They come to us: no delivery, so no delivery fee.', 2: 'They did not ask for an airport.' }, hint: 'They come to us.' }], buttons: [] },
      { id: 'coverage', at: '/staff/offers/new', heading: 'How damage is covered', say: 'Ask the renter how damage is covered: their own insurance, their credit card, or our Protection Plan.',
        widgets: [{ kind: 'info', heading: 'You asked. The customer said', rows: [['Car insurance', 'I do not own a car, so no insurance'], ['Paying by', 'e-Transfer, no credit card']] },
          { kind: 'choice', id: 'cover', label: 'How damage is covered', options: COVER, answer: 2, why: { 0: 'They have no car insurance of their own.', 1: 'They pay by e-Transfer: no credit card covers the car.' }, hint: 'No insurance and no card: the Protection Plan.' }], buttons: [] },
      { id: 'choice', at: '/staff/offers/new', heading: 'Who found this client', say: 'Choose who found this client: I sourced this client, or Entered for CarmaCars.',
        widgets: [{ kind: 'choice', id: 'source', label: 'Who found this client', options: ['I sourced this client', 'Entered for CarmaCars'], answer: 1,
          why: { 0: 'The customer called the CarmaCars line: you did not bring them. Claiming them is a false commission claim, and an Admin decides a clash.' }, hint: 'They called our line.' }], buttons: [] },
      { id: 'send', at: '/staff/offers/new', heading: 'Review and send', say: 'Check the summary is right, then press Send the offer.',
        widgets: [{ kind: 'check', id: 'ready', label: 'I checked the renter, the dates, the car and the coverage', hint: 'Tick that you checked the summary.' }],
        buttons: [{ label: 'Send the offer', right: true, tone: 'primary' },
          { label: 'Book it now (no renter approval)', why: 'Book it now skips the renter\'s approval and waits for an Admin. The renter must approve, sign and pay through the offer link.' },
          { label: 'Discard the draft', why: 'That throws the offer away. The customer is waiting for it.' }],
        result: 'In the real portal the renter now gets the offer link by email and text to approve, sign and pay. Here nothing was sent.' }
    ]
  },
  {
    code: 'request', title: 'Answer a booking request', role: 'Customer service', real: '/staff/requests',
    blurb: 'Renters ask for cars on the site. Answer the one waiting longest, fix the car if it is not available, and send the offer.',
    paths: ['cs', 'sales_in_person', 'sales_remote'],
    guides: ['rq-queue', 'rq-go', 'review', 'review-message', 'review-send'],
    labels: [['features/bookings-now/RequestsQueue.tsx', 'Turn into offer'], ['features/bookings-now/RequestsQueue.tsx', 'Licence verified'], ['features/admin/BookingReview.tsx', 'Send the offer'], ['features/admin/BookingReview.tsx', 'Save without sending']],
    steps: [
      { id: 'queue', at: '/staff/requests', heading: 'Requests and offers', say: 'Press Turn into offer on the request waiting longest. Reply within the target time.',
        widgets: [{ kind: 'info', heading: 'Waiting for an offer', rows: [['Request A', 'Waited 12 min · Licence verified'], ['Request B', 'Waited 2 h 5 min · Licence verified · past the reply target']] }],
        buttons: [{ label: 'Turn into offer · Request B', right: true, tone: 'primary' }, { label: 'Turn into offer · Request A', why: 'Request B has waited longest and is past the reply target: answer it first.' }] },
      { id: 'review', at: '/staff/bookings/CC-PRACTICE-2', heading: 'Turn this request into an offer', say: 'Check the renter, the dates and the car they asked for. Change the car if it is not available.',
        widgets: [{ kind: 'info', heading: 'The request', rows: [['Renter', 'Sam Practice · Licence verified'], ['Dates', 'Friday 10:00 to Sunday 18:00'], ['Asked for', '2022 Honda Civic']] },
          { kind: 'choice', id: 'car', label: 'The car', options: CARS, answer: 1, why: { 0: NOT_FREE, 2: 'Available, but a minivan is not what they asked for. Offer the closest available car.' }, hint: 'The Civic is not available: change it to the closest available car.' }], buttons: [] },
      { id: 'message', at: '/staff/bookings/CC-PRACTICE-2', heading: 'A message for the renter', say: 'Add a short message for the renter (optional). Never put a phone number or an email address in it.',
        widgets: [{ kind: 'text', id: 'msg', label: 'Message (optional)', optional: true, forbid: 'contact', multiline: true, hint: 'A short note, for example why the car changed.' }], buttons: [] },
      { id: 'send', at: '/staff/bookings/CC-PRACTICE-2', heading: 'Send', say: 'Press Send the offer. The renter gets the link to approve, sign and pay.', widgets: [],
        buttons: [{ label: 'Send the offer', right: true, tone: 'primary' }, { label: 'Save without sending', why: 'That saves the change, but the renter gets nothing and keeps waiting.' }],
        result: 'In the real portal the renter now has the offer by email and in their account. Here nothing was sent.' }
    ]
  },
  {
    code: 'rental', title: 'Add a rental', role: 'Customer service', real: '/staff/bookings/new',
    blurb: 'A customer already agreed and paid by e-Transfer. Enter the rental so it is on the calendar.',
    paths: ['cs', 'sales_in_person', 'sales_remote', 'field'],
    guides: [],
    labels: [['features/supply/ManualRentalForm.tsx', 'Full legal name'], ['features/supply/ManualRentalForm.tsx', 'Pickup date and time'], ['features/supply/ManualRentalForm.tsx', 'Return date and time'],
      ['features/supply/ManualRentalForm.tsx', 'Rental charge typed by hand'], ['features/supply/ManualRentalForm.tsx', 'Option 3: the Protection Plan'], ['features/supply/ManualRentalForm.tsx', 'Reference (e-Transfer, cheque or transfer number)'],
      ['features/supply/ManualRentalForm.tsx', 'Add the rental'], ['features/supply/ManualRentalForm.tsx', 'Record the past rental'], ['features/supply/ManualRentalForm.tsx', 'Entered for CarmaCars: no commission.']],
    steps: [
      { id: 'open', at: '/staff/bookings', heading: 'Bookings', say: 'Your friend asked you for a car, agreed the rate sheet price and already paid by e-Transfer. Open Add a rental.', widgets: [],
        buttons: [{ label: 'Add a rental', right: true, tone: 'primary' }, { label: 'Send an offer', why: 'They already agreed and paid. An offer would ask them to approve and pay again. Add a rental records it.' }] },
      { id: 'renter', at: '/staff/bookings/new', heading: 'Renter', say: 'Type the renter\'s details.',
        widgets: [{ kind: 'info', heading: 'Your friend', rows: RENTER },
          { kind: 'text', id: 'name', label: 'Full legal name', expect: 'Sam Practice', hint: 'Type the full legal name: Sam Practice.' },
          { kind: 'text', id: 'dob', label: 'Date of birth', type: 'date', expect: '1994-03-08', hint: 'Enter the date of birth: it decides the young driver fee.' }], buttons: [] },
      { id: 'car', at: '/staff/bookings/new', heading: 'Car and dates', say: 'Enter the pickup and the return, each with a date and a time, then choose the car.',
        widgets: [{ kind: 'dates', id: 'when', from: 'Pickup date and time', to: 'Return date and time', hint: 'Enter the pickup and a return after it.' },
          { kind: 'choice', id: 'car', label: 'Car', options: CARS, answer: 1, why: { 0: NOT_FREE, 2: 'Your friend agreed the price of the Corolla, not the minivan.' }, hint: 'The car they agreed: the Corolla.' }], buttons: [] },
      { id: 'price', at: '/staff/bookings/new', heading: 'Rental charge', say: 'The price comes from the rate sheet unless you type another with its reason.',
        widgets: [{ kind: 'choice', id: 'price', label: 'Rental charge', options: ['Rate sheet', 'Rental charge typed by hand'], answer: 0, why: { 1: 'They agreed the rate sheet price. A price typed by hand needs its reason and is checked.' }, hint: 'They agreed the rate sheet price.' },
          { kind: 'choice', id: 'cover', label: 'How damage to the car is covered', options: ['Option 1: the renter\'s own insurance', 'Option 2: credit card coverage', 'Option 3: the Protection Plan'], answer: 2,
            why: { 0: 'Your friend has no car insurance.', 1: 'They paid by e-Transfer: no card covers the car.' }, hint: 'No insurance and no card: the Protection Plan.' }], buttons: [] },
      { id: 'paid', at: '/staff/bookings/new', heading: 'Payment', say: 'Record how it was paid, with the reference from the bank.',
        widgets: [{ kind: 'info', heading: 'The bank notice', rows: [['e-Transfer received', '$412.00 from Sam Practice'], ['Reference', 'CA9PRACT1CE']] },
          { kind: 'choice', id: 'how', label: 'Paid by', options: ['Cash', 'e-Transfer', 'Cheque'], answer: 1, why: { 0: 'The bank notice is an e-Transfer.', 2: 'The bank notice is an e-Transfer.' }, hint: 'It came by e-Transfer.' },
          { kind: 'text', id: 'ref', label: 'Reference (e-Transfer, cheque or transfer number)', expect: 'CA9PRACT1CE', hint: 'Copy the reference from the bank notice.' }], buttons: [] },
      { id: 'source', at: '/staff/bookings/new', heading: 'Who found this client', say: 'Say whether you sourced this client.',
        widgets: [{ kind: 'choice', id: 'source', label: 'Who found this client', options: ['I sourced this client', 'Entered for CarmaCars: no commission.'], answer: 0, why: { 1: 'Your own friend came to you: you sourced this client.' }, hint: 'You brought this customer.' }],
        buttons: [{ label: 'Add the rental', right: true, tone: 'primary' }, { label: 'Record the past rental', why: 'That is for a rental that already ended. This one is coming up.' }],
        result: 'In the real portal the rental is now confirmed and on the calendar, and the renter gets the agreement to sign. Here nothing was saved or sent.' }
    ]
  },
  {
    code: 'lead', title: 'Follow up a lead', role: 'Sales', real: '/staff/leads',
    blurb: 'Text the hottest lead from the CarmaCars number, the way the rules allow.',
    paths: ['cs', 'sales_in_person', 'sales_remote', 'growth'],
    guides: ['quo-body', 'quo-send'],
    labels: [['features/phone/QuoButtons.tsx', 'Sign it CarmaCars']],
    steps: [
      { id: 'pick', at: '/staff/leads', heading: 'Leads', say: 'Leads: the newest and the hottest first. Open the one to follow up now.', widgets: [],
        buttons: [{ label: 'Open · looked at 3 cars today', right: true, tone: 'primary' }, { label: 'Open · asked a question 3 weeks ago', why: 'The newest and the hottest first: the person who looked at 3 cars today.' }] },
      { id: 'text', at: '/staff/leads', heading: 'Text the lead', say: 'Type the text to the lead. Sign it CarmaCars. Never put a phone number or an email address in it.',
        widgets: [{ kind: 'text', id: 'body', label: 'Text', multiline: true, forbid: 'contact', expect: 'CarmaCars', hint: 'Write the text and sign it CarmaCars.' }],
        buttons: [{ label: 'Send', right: true, tone: 'primary' }],
        result: 'In the real portal the text goes from the CarmaCars number and the reply comes back to the Inbox. Here nothing was sent.' }
    ]
  },
  {
    code: 'pickup', title: 'Pickup handover (Check in)', role: 'Field work', real: '/staff/field',
    blurb: 'Hand a car to a renter: the ready check, the renter, the readings, the photos, the damage, signing, then the keys.',
    paths: ['field', 'fleet'],
    guides: ['field-job-pickup', 'ho-ready', 'ho-person', 'ho-readings', 'ho-photos', 'ho-damage', 'ho-tracker', 'ho-sign', 'ho-complete'],
    labels: [['features/field/Checklist.tsx', 'Check in'], ['features/field/Checklist.tsx', 'Ready check'], ['features/field/Checklist.tsx', 'Renter, licence and card'], ['features/field/Checklist.tsx', 'The licence does not match or has expired'],
      ['features/field/Checklist.tsx', 'The person is not the renter on the booking'], ['features/field/Checklist.tsx', 'Odometer, fuel and keys'], ['features/field/Checklist.tsx', 'Take photo'], ['features/field/Checklist.tsx', 'Damage close-up'],
      ['features/field/Checklist.tsx', 'Tracker in place and reporting'], ['features/field/Checklist.tsx', 'Review and sign'], ['features/field/Checklist.tsx', 'Hand over the keys'], ['features/field/Checklist.tsx', 'Save the details']],
    steps: [
      { id: 'job', at: '/staff/field', heading: 'Today', say: 'Open the pickup: on Today, the Check in job.', widgets: [],
        buttons: [{ label: 'Check in · 2023 Toyota Corolla · 10:00', right: true, tone: 'primary' }, { label: 'Check out · 2024 Kia Carnival · 18:00', why: 'Check out is the return of a car coming back. This renter is picking up: Check in.' }] },
      { id: 'ready-fail', at: '/staff/field/jobs/PRACTICE', heading: 'Ready check', say: 'Run the ready check: the agreement is signed and the deposit is in. Fix what it lists before you go on.',
        widgets: [{ kind: 'info', heading: 'Ready check', rows: [['Rental agreement signed', 'Yes'], ['Deposit', 'Not received'], ['Result', 'The ready check failed']] }],
        buttons: [{ label: 'Ask customer service to fix it', right: true, tone: 'primary' }, { label: 'Hand over the keys anyway', why: 'Never release a car before the ready check passes. The renter has not paid the deposit.' }],
        result: 'Customer service records the deposit. The ready check passes: Ready: the car may be released.' },
      { id: 'person', at: '/staff/field/jobs/PRACTICE', heading: 'Renter, licence and card', say: 'Check the renter against their licence and the card they paid with.',
        widgets: [{ kind: 'info', heading: 'In front of you', rows: [['Booking renter', 'Sam Practice'], ['Licence shown', 'Sam Practice, valid to 2029, photo matches'], ['Paid with', 'e-Transfer (no card to check)']] },
          { kind: 'choice', id: 'who', label: 'The check', options: ['The person is the renter and the licence is valid', 'The licence does not match or has expired', 'The person is not the renter on the booking'], answer: 0,
            why: { 1: 'The licence name and photo match and it is valid to 2029.', 2: 'The name and the photo match the booking renter.' }, hint: 'Compare the licence with the booking.' }], buttons: [] },
      { id: 'readings', at: '/staff/field/jobs/PRACTICE', heading: 'Odometer, fuel and keys', say: 'Type the odometer in km, tap the fuel level as the gauge shows it, and count the keys.',
        widgets: [{ kind: 'info', heading: 'The dashboard and the keys', rows: [['Odometer', '48,213 km'], ['Fuel gauge', 'Three quarters'], ['Keys', '2 fobs']] },
          { kind: 'text', id: 'odo', label: 'Odometer (km)', type: 'number', expect: '48213', hint: 'Type the odometer exactly as the dashboard shows it: 48213.' },
          { kind: 'choice', id: 'fuel', label: 'Fuel or charge', options: ['Empty', '1/4', '1/2', '3/4', 'Full'], answer: 3, why: { 4: 'The gauge shows three quarters, not full. A wrong reading charges the renter wrongly at the return.' }, hint: 'Tap the level the gauge shows: three quarters.' },
          { kind: 'text', id: 'keys', label: 'Keys and fobs handed over', type: 'number', expect: '2', hint: 'Count the keys: 2.' }], buttons: [] },
      { id: 'photos', at: '/staff/field/jobs/PRACTICE', heading: 'Photos', say: 'Take every photo in the list: landscape, the whole car in frame. The first one shows the plate.',
        widgets: [{ kind: 'photos', id: 'shots', label: 'Photos', shots: SHOTS, hint: 'Take every photo on the list.' }], buttons: [] },
      { id: 'damage', at: '/staff/field/jobs/PRACTICE', heading: 'Damage', say: 'Mark any damage on the car and take a close-up of each mark.',
        widgets: [{ kind: 'info', heading: 'Your walk-around', rows: [['Rear bumper, left', 'A small scratch']] },
          { kind: 'choice', id: 'dmg', label: 'Damage', options: ['No damage', 'Mark the scratch on the rear bumper'], answer: 1, why: { 0: 'You saw a scratch. Unmarked, it looks new at the return and the renter is billed for it.' }, hint: 'Mark the scratch you saw.' },
          { kind: 'photos', id: 'close', label: 'Damage close-up', shots: ['Rear bumper scratch'], hint: 'Take the close-up of the scratch.' }], buttons: [] },
      { id: 'tracker', at: '/staff/field/jobs/PRACTICE', heading: 'Tracker', say: 'Confirm the tracker is reporting.',
        widgets: [{ kind: 'info', heading: 'Tracker', rows: [['Status', 'Reporting, last seen 1 minute ago']] }, { kind: 'check', id: 'trk', label: 'Tracker in place and reporting', hint: 'Tick it: the tracker reports.' }], buttons: [] },
      { id: 'sign', at: '/staff/field/jobs/PRACTICE', heading: 'Review and sign', say: 'Review the summary with the renter, then both of you sign.',
        widgets: [{ kind: 'check', id: 'renter', label: 'The renter read the summary and signed', hint: 'The renter signs first.' }, { kind: 'check', id: 'me', label: 'I signed', hint: 'Then you sign.' }],
        buttons: [{ label: 'Hand over the keys', right: true, tone: 'primary' }, { label: 'Save the details', why: 'That keeps your progress, but the car is not handed over. Press Hand over the keys when everything is done.' }],
        result: 'In the real portal the renter now gets the photo report by email. Here nothing was saved or sent.' }
    ]
  },
  {
    code: 'return', title: 'Return handover (Check out)', role: 'Field work', real: '/staff/field',
    blurb: 'Take a car back: readings, the same photos as at pickup, only new damage, cleanliness, then complete the return.',
    paths: ['field', 'fleet'],
    guides: ['field-job-return', 'ho-readings', 'ho-photos', 'ho-damage', 'ho-clean', 'ho-sign', 'ho-complete'],
    labels: [['features/field/Checklist.tsx', 'Check out'], ['features/field/Checklist.tsx', 'Odometer, fuel, keys and cleanliness'], ['features/field/Checklist.tsx', 'Damage, compared with pickup'],
      ['features/field/Checklist.tsx', 'Cleanliness evidence'], ['features/field/Checklist.tsx', 'Complete the return']],
    steps: [
      { id: 'job', at: '/staff/field', heading: 'Today', say: 'On Today, open the return job (Check out) for the car coming back.', widgets: [],
        buttons: [{ label: 'Check out · 2023 Toyota Corolla · 18:00', right: true, tone: 'primary' }, { label: 'Check in · 2024 Kia Carnival · 10:00', why: 'Check in hands a car to a renter. The Corolla is coming back: Check out.' }] },
      { id: 'readings', at: '/staff/field/jobs/PRACTICE-R', heading: 'Odometer, fuel, keys and cleanliness', say: 'Type the odometer in km, tap the fuel level, count the keys and say how clean it is.',
        widgets: [{ kind: 'info', heading: 'The car now', rows: [['At pickup', '48,213 km, fuel 3/4, 2 fobs'], ['Odometer now', '48,902 km'], ['Fuel gauge now', 'One quarter'], ['Keys', '2 fobs'], ['Inside', 'Sand on the floor mats, a coffee cup']] },
          { kind: 'text', id: 'odo', label: 'Odometer (km)', type: 'number', expect: '48902', hint: 'Type the odometer as the dashboard shows it now: 48902.' },
          { kind: 'choice', id: 'fuel', label: 'Fuel or charge', options: ['Empty', '1/4', '1/2', '3/4', 'Full'], answer: 1, why: { 3: 'That was the pickup level. Read the gauge now: one quarter.' }, hint: 'The gauge shows one quarter.' },
          { kind: 'choice', id: 'clean', label: 'Cleanliness', options: ['Clean', 'Not clean'], answer: 1, why: { 0: 'Sand on the mats and a cup left inside: not clean.' }, hint: 'Look at the inside.' }], buttons: [] },
      { id: 'photos', at: '/staff/field/jobs/PRACTICE-R', heading: 'Photos', say: 'Take every return photo, the same angles as at pickup.',
        widgets: [{ kind: 'photos', id: 'shots', label: 'Photos', shots: SHOTS, hint: 'Take every photo on the list.' }], buttons: [] },
      { id: 'damage', at: '/staff/field/jobs/PRACTICE-R', heading: 'Damage, compared with pickup', say: 'Compare with the pickup photos: mark anything new and take a close-up.',
        widgets: [{ kind: 'info', heading: 'Your walk-around', rows: [['Rear bumper scratch', 'In the pickup photos'], ['Front right door', 'A dent, not in the pickup photos']] },
          { kind: 'choice', id: 'dmg', label: 'New damage', options: ['No new damage', 'Mark the dent on the front right door', 'Mark the rear bumper scratch'], answer: 1,
            why: { 0: 'The dent is not in the pickup photos: it is new.', 2: 'The scratch was marked at pickup. Mark only new damage.' }, hint: 'Mark only what is new.' },
          { kind: 'photos', id: 'close', label: 'Damage close-up', shots: ['Front right door dent'], hint: 'Take the close-up of the dent.' }], buttons: [] },
      { id: 'clean', at: '/staff/field/jobs/PRACTICE-R', heading: 'Cleanliness evidence', say: 'Not clean: take the cleanliness photos and say what you found.',
        widgets: [{ kind: 'photos', id: 'cleanshots', label: 'Cleanliness evidence', shots: ['Floor mats', 'Cup holder'], hint: 'Take both cleanliness photos.' },
          { kind: 'text', id: 'note', label: 'What you found', multiline: true, hint: 'Say what you found, for example sand on the mats and a cup.' }], buttons: [] },
      { id: 'sign', at: '/staff/field/jobs/PRACTICE-R', heading: 'Review and sign', say: 'Review the summary and sign (the renter too, if they are there).',
        widgets: [{ kind: 'check', id: 'me', label: 'I signed', hint: 'Sign the summary.' }],
        buttons: [{ label: 'Complete the return', right: true, tone: 'primary' }],
        result: 'In the real portal extra km and fuel are charged from the rate sheet, and the deposit review opens for Fleet and Finance. Here nothing was saved.' }
    ]
  },
  {
    code: 'expense', title: 'Log a field expense', role: 'Field work', real: '/staff/field',
    blurb: 'You bought gas for a car with your own money. Send it to Finance with the receipt so you are paid back.',
    paths: ['field'],
    guides: ['field-add', 'add-money', 'money-kind', 'money-amount', 'money-whose', 'money-receipt', 'money-save'],
    labels: [['features/field-portal/AddButton.tsx', 'Money spent'], ['features/field-portal/AddButton.tsx', 'Service record'], ['features/field-portal/AddButton.tsx', 'Amount before tax ($)'],
      ['features/field-portal/AddButton.tsx', 'HST ($, if any)'], ['features/field-portal/AddButton.tsx', 'My own money (pay me back)'], ['features/field-portal/AddButton.tsx', 'Company card/cash'], ['features/field-portal/AddButton.tsx', 'Send to Finance'],
      ['features/field-portal/model.ts', 'Car wash or cleaning']],
    steps: [
      { id: 'add', at: '/staff/field', heading: 'Today', say: 'Press Add at the bottom of Today, then choose Money spent.', widgets: [],
        buttons: [{ label: 'Money spent', right: true, tone: 'primary' }, { label: 'Service record', why: 'Service record is a service or repair with its invoice. Gas is money spent.' }, { label: 'A problem with a car', why: 'Nothing is wrong with the car: you bought gas.' }] },
      { id: 'form', at: '/staff/field', heading: 'Money spent', say: 'What for, the amount before tax and the HST from the receipt, and whose money paid.',
        widgets: [{ kind: 'info', heading: 'The receipt', rows: [['Gas', '$52.21'], ['HST', '$6.79'], ['Total', '$59.00'], ['Paid with', 'Your own debit card']] },
          { kind: 'choice', id: 'kind', label: 'What for', options: ['Gas', 'Car wash or cleaning', 'Parts or supplies', 'Parking or transit'], answer: 0, why: {}, hint: 'It was gas.' },
          { kind: 'text', id: 'amt', label: 'Amount before tax ($)', expect: '52.21', hint: 'Type the amount before tax: 52.21 (not the total).' },
          { kind: 'text', id: 'hst', label: 'HST ($, if any)', expect: '6.79', hint: 'Type the HST from the receipt: 6.79.' },
          { kind: 'choice', id: 'whose', label: 'Whose money?', options: ['My own money (pay me back)', 'Company card/cash'], answer: 0, why: { 1: 'You paid with your own card. Own money is paid back with your pay once Finance approves it.' }, hint: 'You paid with your own card.' },
          { kind: 'photos', id: 'rcpt', label: 'Photo of the receipt', shots: ['Gas receipt'], hint: 'Take the photo of the receipt.' }],
        buttons: [{ label: 'Send to Finance', right: true, tone: 'primary' }],
        result: 'In the real portal Finance gets it to approve, and you are paid back with your pay. Here nothing was sent.' }
    ]
  },
  {
    code: 'payment', title: 'Record an e-Transfer', role: 'Finance', real: '/staff/bookings',
    blurb: 'An e-Transfer arrived at the rental inbox. Find its booking and record the payment with the bank reference.',
    paths: ['finance'],
    guides: ['pay-collect', 'pay-method', 'pay-reference', 'pay-go'],
    labels: [['features/money/BookingMoney.tsx', 'Cash, e-Transfer or another way (record it)'], ['features/money/BookingMoney.tsx', 'A payment link by text'], ['features/money/BookingMoney.tsx', 'Record the rental payment']],
    steps: [
      { id: 'find', at: '/staff/bookings', heading: 'Bookings', say: 'Open the booking the money is for, then its Money tab.',
        widgets: [{ kind: 'info', heading: 'The e-Transfer notice', rows: [['Amount', '$412.00'], ['From', 'Sam Practice'], ['Message', 'CC-PRACTICE-7'], ['Reference', 'CA9PRACT1CE']] }],
        buttons: [{ label: 'Open CC-PRACTICE-7', right: true, tone: 'primary' }, { label: 'Open CC-PRACTICE-3', why: 'The renter wrote the booking number in the message: CC-PRACTICE-7.' }] },
      { id: 'collect', at: '/staff/bookings/CC-PRACTICE-7?tab=money', heading: 'Rental charges', say: 'In Rental charges, press Collect (the amount) rental, then choose how.',
        widgets: [{ kind: 'choice', id: 'how', label: 'How', options: ['A payment link by text', 'Cash, e-Transfer or another way (record it)'], answer: 1, why: { 0: 'The money is already in. A link would ask the renter to pay again.' }, hint: 'The money already came: record it.' }], buttons: [] },
      { id: 'method', at: '/staff/bookings/CC-PRACTICE-7?tab=money', heading: 'Record it', say: 'Paid by e-Transfer. Leave Amount empty for the full balance; type less for a part. Type the reference from the bank.',
        widgets: [{ kind: 'choice', id: 'method', label: 'Paid by', options: ['Cash', 'e-Transfer', 'Cheque'], answer: 1, why: { 0: 'It came by e-Transfer.', 2: 'It came by e-Transfer.' }, hint: 'It came by e-Transfer.' },
          { kind: 'text', id: 'amount', label: 'Amount ($)', optional: true, hint: 'The e-Transfer is the full balance: leave it empty.' },
          { kind: 'text', id: 'ref', label: 'Reference', expect: 'CA9PRACT1CE', hint: 'Copy the reference from the notice: CA9PRACT1CE.' }],
        buttons: [{ label: 'Record the rental payment', right: true, tone: 'primary' }],
        result: 'In the real portal the payment is on the booking and the renter gets the receipt. Above your single limit it waits for an Admin. Here nothing was saved or sent.' }
    ]
  },
  {
    code: 'deposit', title: 'Review a deposit', role: 'Finance', real: '/staff/deposit-reviews',
    blurb: 'After a return, check the tolls and tickets for the rental\'s dates before the deposit is released or billed.',
    paths: ['finance', 'fleet'],
    guides: ['dr-list', 'dr-state', 'dr-items', 'dr-places', 'dr-money'],
    labels: [['features/deposit-review/ReviewPage.tsx', 'None found'], ['features/deposit-review/ReviewPage.tsx', 'A ticket'], ['features/deposit-review/ReviewPage.tsx', 'Amount to bill (if an issue)'],
      ['features/deposit-review/ReviewPage.tsx', 'Your note (required for an issue)'], ['features/deposit-review/ReviewPage.tsx', 'Bill or release on Money']],
    steps: [
      { id: 'state', at: '/staff/bookings/CC-PRACTICE-7/deposit-review', heading: 'Where it stands', say: 'The deposit, when it is promised back and what still keeps it held.',
        widgets: [{ kind: 'info', heading: 'Deposit', rows: [['Deposit', '$500.00'], ['Return', 'No new damage marked at the return'], ['Fuel and km', 'Charged at the return']] }], buttons: [] },
      { id: 'places', at: '/staff/bookings/CC-PRACTICE-7/deposit-review', heading: 'Tolls and tickets', say: 'Search the plate at each place for the rental\'s dates and record None found or A ticket. An issue needs a note and the amount to bill.',
        widgets: [{ kind: 'info', heading: 'What you found', rows: [['Toll operator', 'No notice for these dates'], ['City parking site', 'A parking ticket on day 2: $45.00']] },
          { kind: 'choice', id: 'toll', label: 'Toll operator', options: ['None found', 'A ticket'], answer: 0, why: { 1: 'The toll operator shows nothing for these dates.' }, hint: 'The toll operator shows nothing.' },
          { kind: 'choice', id: 'park', label: 'Parking', options: ['None found', 'A ticket'], answer: 1, why: { 0: 'The city site shows a ticket on day 2. Missing it means the company pays it.' }, hint: 'The city site shows a ticket.' },
          { kind: 'text', id: 'bill', label: 'Amount to bill (if an issue)', expect: '45', hint: 'Bill the ticket: 45.00.' },
          { kind: 'text', id: 'note', label: 'Your note (required for an issue)', multiline: true, hint: 'Say what the ticket is: parking, day 2.' }],
        buttons: [{ label: 'Bill or release on Money', right: true, tone: 'primary' }],
        result: 'In the real portal you now open Money to bill the $45.00 ticket and release the rest. Here nothing was saved.' }
    ]
  },
  {
    code: 'approve', title: 'Approve field expenses', role: 'Finance', real: '/staff/field-spending',
    blurb: 'Approve what the receipt proves, decline what it does not, and mark paid back once the person is paid.',
    paths: ['finance'],
    guides: ['field-spending', 'reimbursements'],
    labels: [['features/field-portal/FinancePanels.tsx', 'Approve'], ['features/field-portal/FinancePanels.tsx', 'Decline'], ['features/field-portal/FinancePanels.tsx', 'Our own expense'],
      ['features/field-portal/FinancePanels.tsx', 'Say why it is declined: they see the reason.'], ['features/field-portal/FinancePanels.tsx', 'Mark paid back']],
    steps: [
      { id: 'ok', at: '/staff/field-spending', heading: 'Field spending to approve or pay back', say: 'Each expense, its receipt and whose money paid. The receipt matches: say who it is for and approve it.',
        widgets: [{ kind: 'info', heading: 'Expense 1', rows: [['What', 'Gas for the Corolla before a pickup'], ['Amount', '$52.21 + HST $6.79'], ['Receipt', 'Gas $52.21, HST $6.79'], ['Whose money', 'Their own money: pay back']] },
          { kind: 'choice', id: 'for', label: 'Who is it for?', options: ['Our own expense', 'Billed to a renter\'s rental'], answer: 0, why: { 1: 'The gas was before the pickup: the renter did not use it.' }, hint: 'Gas before a pickup is our own expense.' }],
        buttons: [{ label: 'Approve', right: true, tone: 'primary' }, { label: 'Decline', why: 'The receipt matches the amount: approve it.' }] },
      { id: 'no', at: '/staff/field-spending', heading: 'Field spending to approve or pay back', say: 'The next one does not match its receipt. Decline it with the reason.',
        widgets: [{ kind: 'info', heading: 'Expense 2', rows: [['What', 'Car wash'], ['Amount', '$30.00'], ['Receipt', 'Car wash $18.00']] },
          { kind: 'text', id: 'why', label: 'Say why it is declined: they see the reason.', multiline: true, hint: 'Say why: the receipt shows $18.00, not $30.00.' }],
        buttons: [{ label: 'Decline', right: true, tone: 'primary' }, { label: 'Approve', why: 'The receipt shows $18.00. Approving $30.00 pays money no receipt proves.' }] },
      { id: 'paid', at: '/staff/field-spending', heading: 'Reimbursements owed', say: 'You sent the person their money. Mark paid back once you have paid the person.', widgets: [],
        buttons: [{ label: 'Mark paid back', right: true, tone: 'primary' }], result: 'In the real portal the person is told it is paid. Here nothing was saved or sent.' }
    ]
  },
  {
    code: 'service', title: 'Car maintenance', role: 'Fleet', real: '/staff/maintenance',
    blurb: 'Overdue first: book the service, then record it with the odometer and the cost.',
    paths: ['fleet'],
    guides: ['maint-overview', 'tally-overdue', 'maint-cars'],
    labels: [['features/maintenance/Views.tsx', 'Most urgent first'], ['features/maintenance/Views.tsx', 'Record a service'], ['features/maintenance/Views.tsx', 'Odometer (km)'], ['features/maintenance/Views.tsx', 'Cost before HST']],
    steps: [
      { id: 'pick', at: '/staff/maintenance', heading: 'Most urgent first', say: 'What is due and overdue across the fleet. Overdue first: book the service.',
        widgets: [{ kind: 'info', heading: 'Cars', rows: [['2023 Toyota Corolla', 'Oil and filter: overdue by 1,200 km'], ['2024 Kia Carnival', 'Tire rotation: due in 2 weeks']] }],
        buttons: [{ label: 'Book the Corolla\'s oil change', right: true, tone: 'primary' }, { label: 'Book the Carnival\'s rotation', why: 'Overdue first: the Corolla is past its oil change.' }] },
      { id: 'record', at: '/staff/maintenance', heading: 'Record a service', say: 'The shop did the oil change. Record it from the invoice.',
        widgets: [{ kind: 'info', heading: 'The invoice', rows: [['Work', 'Oil and filter'], ['Odometer', '49,413 km'], ['Cost', '$89.00 + HST']] },
          { kind: 'choice', id: 'what', label: 'What was done', options: ['Oil and filter', 'Tire rotation', 'Brake pads and rotors'], answer: 0, why: { 1: 'The invoice says oil and filter.', 2: 'The invoice says oil and filter.' }, hint: 'Read the invoice.' },
          { kind: 'text', id: 'odo', label: 'Odometer (km)', type: 'number', expect: '49413', hint: 'Type the odometer from the invoice: 49413.' },
          { kind: 'text', id: 'cost', label: 'Cost before HST', expect: '89', hint: 'Type the cost before HST: 89.00.' }],
        buttons: [{ label: 'Record a service', right: true, tone: 'primary' }], result: 'In the real portal the next oil change is now planned from this one. Here nothing was saved.' }
    ]
  }
];

/** REQ-794: the screen runs, then the job runs (both sides) */
export const RUNS: Run[] = [...SCREEN_RUNS, ...JOB_RUNS];

export const runByCode = (code: string): Run | undefined => RUNS.find((r) => r.code === code);
