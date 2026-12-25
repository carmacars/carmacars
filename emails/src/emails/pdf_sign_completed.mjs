import { hero, small, facts, button } from '../components.mjs';
import { FROM } from '../brand.mjs';

export default {
  code: 'pdf_sign_completed',
  audience: 'partner',
  category: 'transactional',
  from: FROM.hello,
  digest: false,
  trigger: 'REQ-1339 (7552): every signer of a PDF sent from Send to sign has signed. The signed copy with its certificate goes to the sender and to each signer, attached and as a 7-day link.',
  timing: 'When the signed copy is ready, minutes after the last signature',
  subject: 'Signed by everyone: {{doc_title}}',
  preheader: 'Your signed copy is attached.',
  ref: 'Signed document',
  body: [
    hero('Signed document', 'Everyone has signed', 'Hi {{first_name}}, the signed copy of {{doc_title}} is attached. Its last page is the certificate: who signed, when and how.'),
    facts(['Document', '{{doc_title}}'], ['Sent by', '{{sender_name}}'], ['Completed', '{{signed_on}}']),
    button('Open the signed copy', '{{supporting_document_url}}'),
    small('The link works for {{link_expiry}}. Keep the attached copy for your records.'),
  ],
  sample: {
    sender_name: 'Jordan Rossi', doc_title: 'Services agreement', signed_on: 'Dec 24, 2026', supporting_document_url: 'https://carmacars.ca/d/sample-signed-copy', link_expiry: '7 days',
  },
};
