import { hero, p, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'pdf_sign_request',
  audience: 'partner',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-1339 (7552): a PDF is sent for signature from Send to sign (Admin, staff, owner or partner). Each signer gets their own link; a reminder sends a new link and the earlier one stops working.',
  timing: 'When the sender presses Send, or Remind',
  subject: '{{reminder_line}}{{sender_name}} asks you to sign: {{doc_title}}',
  preheader: 'Read the document and sign it with your own link.',
  ref: 'Document to sign',
  body: [
    hero('Document to sign', '{{doc_title}}', 'Hi {{first_name}}, {{sender_name}} sent you this document to read and sign.'),
    facts(['Document', '{{doc_title}}'], ['Sent by', '{{sender_name}}'], ['Link works until', '{{link_until}}']),
    button('Read and sign', '@pdf_sign'),
    p('No account is needed. The link is yours alone: do not forward it.'),
    small('If you did not expect this email, do not sign. Reply to it and we will look into it.'),
  ],
  sample: {
    token: '3f9c1b2a7d4e4c8a9b0e6f1d2c3b4a5e3f9c1b2a7d4e4c8a9b0e6f1d2c3b4a5e', sender_name: 'Jordan Rossi', doc_title: 'Services agreement', link_until: 'Jan 7, 2027', reminder_line: '',
  },
};
