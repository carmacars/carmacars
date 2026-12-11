// The words of /verify (tamper evidence, 0154). No imports: the website's page and the native app's screen (REQ-844)
// read this one copy.
export const VERIFY = {
  title: 'Check a signed document',
  lead: 'Choose a signed document from CarmaCars: a rental agreement or amendment, an owner, partner, investment or staff agreement, a form, a schedule or an evidence file. We compare its fingerprint (SHA-256) with the one recorded when it was signed. A copy changed in any way does not match.',
  label: 'The PDF to check', checking: 'Checking…',
  foundTitle: 'Recorded by CarmaCars', found: (title: string | undefined, day: string | undefined) => `${title} recorded ${day}. This file is exactly the one signed.`,
  missingTitle: 'Not recorded', missing: 'This file does not match any signed CarmaCars document. It may have been changed, or it is not a signed copy.',
  sha: 'SHA-256:',
  stays: 'The file stays on your device: only its fingerprint is checked. The answer says whether the document was recorded and when, nothing about the people in it.'
} as const;
