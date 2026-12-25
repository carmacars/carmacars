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
// REQ-999 (6394): every email to rent@ is kept on the site and tied to its booking.
// REQ-1051 (Dec 12): rent@ has no forwarding to in.carmacars.ca (Gmail showed it off, and no email was stored for 90 days),
// so this script sends every new email to the site itself every 5 minutes (Turo and bounces are left out; the site
// keeps each message once, and an e-Transfer notice in them is matched for Finance too). Run "backfillEmails" once to send
// the last 90 days. After updating, Run "setup" once again.
const STORE = 'https://carmacars.ca/api/inbound/store';
const TOKEN = 'PASTE_TOKEN_HERE';
const MAILBOX = 'rent@carmacars.ca';
// REQ-1380 (Dec 25): not only the inbox. Gmail filters move Google, Apple, Cloudflare and AWS emails straight to a label, so
// "in:inbox" never saw them. Left out: our own alert digests, job applicants and TestFlight notices.
const EVERY_MAIL = '-in:sent -in:drafts -in:chats -subject:"CarmaCars alerts" -from:(indeed.com OR indeedemail.com OR email.apple.com)';

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'syncTuro') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncTuro').timeBased().everyMinutes(5).create();
  sync_('from:turo.com newer_than:30d'); // the first run also sends the last 30 days of Turo emails
}

function syncTuro() {
  sync_('from:turo.com newer_than:3d');
  sync_('from:(mailer-daemon OR postmaster) newer_than:3d', BOUNCES, /mailer-daemon|postmaster/i);
  sync_('"e-Transfer" ("sent you" OR deposited) newer_than:3d', ETRANSFERS, /interac|e-?transfer|bank|rbc|td|cibc|bmo|scotia|tangerine|desjardins|simplii|eq/i);
  sync_(EVERY_MAIL + ' newer_than:2d -from:turo.com -from:(mailer-daemon OR postmaster) -from:me', STORE, /@/, 'seen_store');
}

// Runs a day at a time and picks up where it stopped (Apps Script stops a run at 6 minutes), so it may take several runs:
// it schedules the next run by itself until the 90 days are sent, then removes that trigger.
function backfillEmails() {
  const props = PropertiesService.getScriptProperties();
  const started = Date.now();
  const tz = Session.getScriptTimeZone();
  let day = props.getProperty('backfill_day') ? new Date(props.getProperty('backfill_day')) : new Date(Date.now() - 90 * 864e5);
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'backfillEmails') ScriptApp.deleteTrigger(t); });
  while (day.getTime() < Date.now() + 864e5) {
    const next = new Date(day.getTime() + 864e5);
    // e-Transfer notices are left out: an old one would raise a Match e-Transfer To do and a staff email (Dec 12: 13 did).
    const q = EVERY_MAIL + ' after:' + Utilities.formatDate(day, tz, 'yyyy/MM/dd') + ' before:' + Utilities.formatDate(next, tz, 'yyyy/MM/dd') +
      ' -from:turo.com -from:(mailer-daemon OR postmaster) -from:me -from:interac.ca';
    for (let start = 0; start < 1000; start += 100) {
      const threads = GmailApp.search(q, start, 100);
      threads.forEach(function (thread) {
        thread.getMessages().forEach(function (msg) {
          const res = UrlFetchApp.fetch(STORE, {
            method: 'post', contentType: 'message/rfc822', payload: raw_(msg), muteHttpExceptions: true,
            headers: { Authorization: 'Bearer ' + TOKEN, 'x-envelope-from': MAILBOX, 'x-envelope-to': MAILBOX }
          });
          if (res.getResponseCode() !== 200) console.warn('CarmaCars answered ' + res.getResponseCode() + ' for ' + msg.getSubject());
        });
      });
      if (threads.length < 100) break;
    }
    day = next;
    props.setProperty('backfill_day', day.toISOString());
    if (Date.now() - started > 4 * 60 * 1000) { // leave room before the 6-minute stop; carry on in a minute
      ScriptApp.newTrigger('backfillEmails').timeBased().after(60 * 1000).create();
      console.log('Backfill sent up to ' + Utilities.formatDate(day, tz, 'yyyy/MM/dd') + '; next run in a minute.');
      return;
    }
  }
  props.deleteProperty('backfill_day');
  console.log('Backfill done: the last 90 days are on the site.');
}

// Starts the 90 days again from the first day (the site keeps each email once, so a second pass only adds what was missed).
function backfillFromStart() {
  PropertiesService.getScriptProperties().deleteProperty('backfill_day');
  backfillEmails();
}

function sync_(query, endpoint, fromRe, key) {
  endpoint = endpoint || ENDPOINT;
  fromRe = fromRe || /turo\.com/i;
  key = key || 'seen'; // the inbox copy keeps its own list, so an e-Transfer sent to Finance is still stored
  const props = PropertiesService.getScriptProperties();
  const seen = JSON.parse(props.getProperty(key) || '[]');
  const done = {};
  seen.forEach(function (id) { done[id] = true; });
  const threads = GmailApp.search(query, 0, 100);
  threads.forEach(function (thread) {
    thread.getMessages().forEach(function (msg) {
      const id = msg.getId();
      if (done[id] || !fromRe.test(msg.getFrom())) return;
      const res = UrlFetchApp.fetch(endpoint, {
        method: 'post', contentType: 'message/rfc822', payload: raw_(msg), muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + TOKEN, 'x-envelope-from': MAILBOX, 'x-envelope-to': MAILBOX }
      });
      if (res.getResponseCode() === 200) { done[id] = true; seen.push(id); }
      else console.warn('CarmaCars answered ' + res.getResponseCode() + ' for ' + msg.getSubject());
    });
  });
  props.setProperty(key, JSON.stringify(seen.slice(-2000)));
}

// The site takes up to 3 MB. A bigger email (attachments) goes as its headers and text alone, so it is still kept (Dec 12:
// the backfill got 413 for emails with photos and PDFs).
function raw_(msg) {
  const raw = msg.getRawContent();
  if (raw.length < 2900000) return raw;
  const h = function (k, v) { return v ? k + ': ' + String(v).replace(/[\r\n]+/g, ' ') + '\r\n' : ''; };
  return h('From', msg.getFrom()) + h('To', msg.getTo()) + h('Subject', msg.getSubject()) + h('Date', msg.getDate().toUTCString()) +
    h('Message-ID', msg.getHeader('Message-ID')) + 'MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' +
    msg.getPlainBody().slice(0, 20000) + '\r\n(Attachments left out: the email was over 3 MB.)\r\n';
}
