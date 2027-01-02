import { hero } from '../components.mjs';
import { FROM } from '../brand.mjs';

// REQ-1562 (8015): a plain business letter. Everything the law asks for is in the footer of every marketing email: our name,
// our mailing address, why they get it, and the unsubscribe link.
export default {
  code: 'outreach_letter',
  audience: 'partner',
  category: 'marketing',
  from: FROM.hello,
  digest: false,
  noContact: true,
  help: '**Questions?** Reply to this email.',
  trigger: 'Outreach to a newspaper, a blog, a car rental company, a business that owns cars, or a body shop (REQ-1562, migration 8015, app.outreach_run). Sent only when its kind is switched on in Admin > Marketing > Outreach, to an address the business shows on its own website, after the site has read that page. One letter and at most one follow-up; none after an answer.',
  timing: 'Working days, in the marketing hours, a few a day',
  subject: '{{subject_line}}',
  preheader: 'A letter from CarmaCars in Toronto.',
  ref: 'Letter',
  footer: 'You are receiving this because {{consent_reason}}.',
  body: [
    hero('A letter from Toronto', '{{subject_line}}', ''),
    { type: 'p', text: '{{message_body}}', pre: true },
  ],
  sample: {
    subject_line: 'Listing some of your cars with CarmaCars',
    message_body: 'Hello,\n\nYour website shows a fleet of vans for local moves.\n\nWe are CarmaCars, a car rental company in Toronto. We also list the cars of other rental companies on our website.\n\nCarmaCars',
    consent_reason: 'Sample Rentals shows this address on its website',
  },
};
