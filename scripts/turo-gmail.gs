// CarmaCars: Turo emails from rent@carmacars.ca's Gmail to the website (Turo by email, migration 0063).
// Paste into script.google.com (signed in as rent@carmacars.ca), put the token in TOKEN, then Run "setup" once.
// Every 5 minutes it sends each new email from turo.com, as received, to carmacars.ca, which reads the trip and blocks
// the car's calendar. Each email is sent once (its id is remembered). Nothing in Gmail is changed or deleted.
// R51 (5204): bounce emails (mailer-daemon, postmaster: emails that an insurer's server refused) go to /api/inbound/bounce
// the same way, so the site marks the send failed and tells an Admin. After updating, Run "setup" once again.
// 5350 (REQ-038): the e-Transfer emails (from Interac or the bank) go to /api/inbound/etransfer the same way, so the site
// matches each to its booking for Finance. Run this script in the mailbox that gets the e-Transfer emails (the company
// e-Transfer email of Program settings), or forward those emails to rent@. After updating, Run "setup" once again.
const ENDPOINT = 'https://carmacars.ca/api/inbound/turo';
const BOUNCES = 'https://carmacars.ca/api/inbound/bounce';
const ETRANSFERS = 'https://carmacars.ca/api/inbound/etransfer';
// REQ-999 (6394): every email to rent@ is kept on the site and tied to its booking. New mail reaches the site through the
// forwarding to in.carmacars.ca; Run "backfillEmails" once to send the last 30 days (Turo and bounces are left out; the
// site keeps each message once, and an e-Transfer notice in them is matched for Finance too).
const STORE = 'https://carmacars.ca/api/inbound/store';
const TOKEN = 'PASTE_TOKEN_HERE';
const MAILBOX = 'rent@carmacars.ca';

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'syncTuro') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncTuro').timeBased().everyMinutes(5).create();
  sync_('from:turo.com newer_than:30d'); // the first run also sends the last 30 days of Turo emails
}

function syncTuro() {
  sync_('from:turo.com newer_than:3d');
  sync_('from:(mailer-daemon OR postmaster) newer_than:3d', BOUNCES, /mailer-daemon|postmaster/i);
  sync_('"e-Transfer" ("sent you" OR deposited) newer_than:3d', ETRANSFERS, /interac|e-?transfer|bank|rbc|td|cibc|bmo|scotia|tangerine|desjardins|simplii|eq/i);
}

function backfillEmails() {
  const q = 'in:inbox newer_than:30d -from:turo.com -from:(mailer-daemon OR postmaster) -from:me';
  for (let start = 0; start < 2000; start += 100) {
    const threads = GmailApp.search(q, start, 100);
    if (!threads.length) return;
    threads.forEach(function (thread) {
      thread.getMessages().forEach(function (msg) {
        const res = UrlFetchApp.fetch(STORE, {
          method: 'post', contentType: 'message/rfc822', payload: msg.getRawContent(), muteHttpExceptions: true,
          headers: { Authorization: 'Bearer ' + TOKEN, 'x-envelope-from': MAILBOX, 'x-envelope-to': MAILBOX }
        });
        if (res.getResponseCode() !== 200) console.warn('CarmaCars answered ' + res.getResponseCode() + ' for ' + msg.getSubject());
      });
    });
  }
}

function sync_(query, endpoint, fromRe) {
  endpoint = endpoint || ENDPOINT;
  fromRe = fromRe || /turo\.com/i;
  const props = PropertiesService.getScriptProperties();
  const seen = JSON.parse(props.getProperty('seen') || '[]');
  const done = {};
  seen.forEach(function (id) { done[id] = true; });
  const threads = GmailApp.search(query, 0, 100);
  threads.forEach(function (thread) {
    thread.getMessages().forEach(function (msg) {
      const id = msg.getId();
      if (done[id] || !fromRe.test(msg.getFrom())) return;
      const res = UrlFetchApp.fetch(endpoint, {
        method: 'post', contentType: 'message/rfc822', payload: msg.getRawContent(), muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + TOKEN, 'x-envelope-from': MAILBOX }
      });
      if (res.getResponseCode() === 200) { done[id] = true; seen.push(id); }
      else console.warn('CarmaCars answered ' + res.getResponseCode() + ' for ' + msg.getSubject());
    });
  });
  props.setProperty('seen', JSON.stringify(seen.slice(-2000)));
}
