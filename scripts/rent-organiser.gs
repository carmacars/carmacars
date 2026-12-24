// CarmaCars (REQ-116): sorts rent@carmacars.ca mail into a short list of plain labels and sends one digest at 8 AM Toronto.
// Paste into script.google.com while signed in as rent@carmacars.ca, then Run "setup" once and accept Google's access screen.
// Safe by design: it only adds labels and sends the digest to rent@ itself. It never deletes, trashes, archives or marks mail
// as read, and it never sends anything to anyone else. Filters never move mail out of the inbox.
// Nothing here is tied to any other business: it runs inside this one mailbox.
const MAILBOX = 'rent@carmacars.ca';

// One label, one sentence on what it catches. Order matters: the first match wins.
const LABELS = [
  { name: 'CC Bounces',   says: 'Delivery failures: an email we sent was refused.',        q: 'from:(mailer-daemon OR postmaster)' },
  { name: 'CC Turo',      says: 'Turo trip emails.',                                        q: 'from:turo.com' },
  { name: 'CC Payments',  says: 'e-Transfers, card and payout notices.',                    q: '("e-Transfer" OR interac OR airwallex OR payout OR receipt OR invoice) -from:turo.com' },
  { name: 'CC Insurers',  says: 'Insurance companies and claims.',                          q: '(insurance OR insurer OR claim OR adjuster OR policy)' },
  { name: 'CC Hiring',    says: 'Applicants, interviews and staff pay.',                    q: '(applicant OR application OR interview OR onlinejobs OR indeed OR resume)' },
  { name: 'CC Tools',     says: 'Notices from our software and accounts (Google, Cloudflare, Apple, Quo, GitHub).', q: 'from:(google.com OR cloudflare.com OR apple.com OR quo.com OR openphone.com OR github.com OR amazon.com OR aws.amazon.com)' },
  { name: 'CC Renters',   says: 'Everything else from people: renters, owners and leads. Answer these first.', q: '-category:promotions -category:social' },
];

function setup() {
  LABELS.forEach(function (l) { if (!GmailApp.getUserLabelByName(l.name)) GmailApp.createLabel(l.name); });
  if (!GmailApp.getUserLabelByName('CC Done')) GmailApp.createLabel('CC Done');
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['sortMail', 'morningDigest'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sortMail').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('morningDigest').timeBased().atHour(8).nearMinute(0).everyDays(1).inTimezone('America/Toronto').create();
  sortMail(30);
}

// Labels each inbox thread that has no CC label yet with the first label whose search matches it.
function sortMail(days) {
  const none = LABELS.map(function (l) { return '-label:"' + l.name + '"'; }).join(' ');
  const base = 'in:inbox newer_than:' + (days || 3) + 'd ' + none;
  LABELS.forEach(function (l) {
    const threads = GmailApp.search(base + ' ' + l.q, 0, 100);
    if (threads.length) GmailApp.getUserLabelByName(l.name).addToThreads(threads);
  });
}

// One email to rent@ at 8 AM: every labelled inbox thread without CC Done, read or not, the oldest first. Adding CC Done to a
// thread takes it off the list. The digest changes nothing in Gmail.
function morningDigest() {
  const rows = [];
  let total = 0;
  LABELS.forEach(function (l) {
    const t = openThreads('label:"' + l.name + '"');
    total += t.length;
    if (!t.length) return;
    rows.push('== ' + l.name + ': ' + t.length + ' open (' + l.says + ')');
    t.reverse().forEach(function (th) {
      const days = Math.floor((Date.now() - th.getLastMessageDate().getTime()) / 86400000);
      rows.push('- ' + th.getFirstMessageSubject() + (days > 0 ? ' (' + days + ' d old)' : '') + (th.isUnread() ? ', unread' : ''));
    });
    rows.push('');
  });
  const unsorted = openThreads('is:unread newer_than:7d ' + LABELS.map(function (l) { return '-label:"' + l.name + '"'; }).join(' ')).length;
  if (unsorted) rows.push('Not sorted yet: ' + unsorted);
  if (total) rows.push('', 'Done with one? Add the label CC Done.');
  const subject = total ? 'Mailbox digest: ' + total + ' open' : 'Mailbox digest: nothing open';
  GmailApp.sendEmail(MAILBOX, subject, rows.join('\n') || 'Nothing is waiting.');
}

// Every inbox thread the search finds that is not marked CC Done. Gmail hands out at most 500 a call.
function openThreads(q) {
  const all = [];
  let page;
  do {
    page = GmailApp.search('in:inbox -label:"CC Done" ' + q, all.length, 500);
    Array.prototype.push.apply(all, page);
  } while (page.length === 500);
  return all;
}
