// CarmaCars (REQ-116, REQ-576): sorts rent@carmacars.ca mail under the six plain labels of that mailbox, sends one digest at 8 AM
// Toronto, and brings wanted mail back from the trash.
// Paste into script.google.com while signed in as rent@carmacars.ca, then Run "setup" once and accept Google's access screen.
// Safe by design: it adds labels, moves wanted mail out of the trash and sends the digest to rent@ itself. It never deletes,
// trashes, archives or marks mail as read, and it never sends anything to anyone else.
// Nothing here is tied to any other business: it runs inside this one mailbox.
const MAILBOX = 'rent@carmacars.ca';

// One label, one sentence on what it catches. Order matters: the first match wins. These are the labels the mailbox already has
// (the older "CC ..." labels were removed on Dec 11), so the script fills the same list the filters fill.
const LABELS = [
  { name: 'ALERTS',    says: 'Delivery failures and security warnings.',                 q: '(from:(mailer-daemon OR postmaster) OR subject:("security alert"))' },
  { name: 'MONEY',     says: 'e-Transfers, card and payout notices, bills and receipts.', q: '("e-Transfer" OR interac OR airwallex OR payout OR receipt OR invoice) -from:turo.com' },
  { name: 'INSURANCE', says: 'Insurance companies and claims.',                          q: '(insurance OR insurer OR claim OR adjuster)' },
  { name: 'HIRING',    says: 'Applicants, interviews and staff pay.',                    q: '(applicant OR interview OR onlinejobs OR indeed OR resume)' },
  { name: 'SERVICES',  says: 'Notices from our software and accounts (Google, Cloudflare, Apple, Quo, GitHub, Amazon).', q: 'from:(google.com OR cloudflare.com OR apple.com OR quo.com OR openphone.com OR github.com OR amazon.com)' },
  { name: 'BOOKINGS',  says: 'Everything else from people: renters, owners, leads and Turo trips. Answer these first.', q: '-category:promotions -category:social' },
];
// Mail that came back from the trash carries this label, so what was thrown away on purpose can be picked out in one place.
const BACK = 'BACK FROM TRASH';
// Wanted mail: from a person or a company we work with. Promotions, social notices and spam stay in the trash.
const WANTED = 'in:trash -in:spam -category:promotions -category:social -from:me';

function setup() {
  LABELS.map(function (l) { return l.name; }).concat([BACK]).forEach(function (n) { if (!GmailApp.getUserLabelByName(n)) GmailApp.createLabel(n); });
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['sortMail', 'morningDigest'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sortMail').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('morningDigest').timeBased().atHour(8).nearMinute(0).everyDays(1).inTimezone('America/Toronto').create();
  restoreTrash();
  label_(30);
}

// Every 10 minutes (the trigger passes its own event object, so this takes no argument).
function sortMail() { label_(3); }

// Labels each inbox thread that has none of our labels yet with the first label whose search matches it.
function label_(days) {
  const none = LABELS.map(function (l) { return '-label:"' + l.name + '"'; }).join(' ');
  const base = 'in:inbox newer_than:' + days + 'd ' + none;
  LABELS.forEach(function (l) {
    const threads = GmailApp.search(base + ' ' + l.q, 0, 100);
    if (threads.length) GmailApp.getUserLabelByName(l.name).addToThreads(threads);
  });
}

// Moves the wanted mail still in the trash back to the inbox (Gmail empties the trash after 30 days). Setup runs it once; it can be
// run again by hand. A thread restored once and thrown away again keeps its label and stays in the trash.
function restoreTrash() {
  const back = GmailApp.getUserLabelByName(BACK);
  let moved = 0;
  for (let i = 0; i < 20; i++) {
    const threads = GmailApp.search(WANTED + ' -label:"' + BACK + '"', 0, 100);
    if (!threads.length) break;
    back.addToThreads(threads);
    GmailApp.moveThreadsToInbox(threads);
    moved += threads.length;
  }
  console.log(moved + ' threads moved from the trash to the inbox, under ' + BACK);
}

// One email to rent@ at 8 AM: what is unread under each label, the oldest first, and wanted mail that landed in the trash in the
// last day (a filter still set to delete shows here). Reading it changes nothing in Gmail.
function morningDigest() {
  const rows = [];
  let total = 0;
  const trashed = GmailApp.search(WANTED + ' newer_than:1d -label:"' + BACK + '"', 0, 50);
  if (trashed.length) {
    rows.push('== In the trash since yesterday: ' + trashed.length + ' (if you did not delete these, a filter did: Gmail, Settings, Filters)');
    trashed.slice(0, 8).forEach(function (th) { rows.push('- ' + th.getFirstMessageSubject()); });
    rows.push('');
  }
  LABELS.forEach(function (l) {
    const t = GmailApp.search('label:"' + l.name + '" is:unread in:inbox', 0, 50);
    total += t.length;
    if (!t.length) return;
    rows.push('== ' + l.name + ': ' + t.length + ' unread (' + l.says + ')');
    t.slice().reverse().slice(0, 8).forEach(function (th) {
      const days = Math.floor((Date.now() - th.getLastMessageDate().getTime()) / 86400000);
      rows.push('- ' + th.getFirstMessageSubject() + (days > 0 ? ' (' + days + ' d old)' : ''));
    });
    rows.push('');
  });
  const unsorted = GmailApp.search('in:inbox is:unread newer_than:7d ' + LABELS.map(function (l) { return '-label:"' + l.name + '"'; }).join(' '), 0, 50).length;
  if (unsorted) rows.push('Not sorted yet: ' + unsorted);
  const subject = total ? 'Mailbox digest: ' + total + ' unread to look at' : 'Mailbox digest: nothing unread';
  GmailApp.sendEmail(MAILBOX, subject, rows.join('\n') || 'Nothing is waiting.');
}
