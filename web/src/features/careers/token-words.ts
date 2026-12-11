// The words of a candidate's personal pages (the links in our emails): booking the interview call, confirming it, the
// Sales referral, the AI interview and the interview call. No imports: the website's pages and the native app's
// screens (apps/carmacars-native/app/careers and app/call, REQ-844) read this one copy.
export const CAREER = {
  invalidTitle: 'This link is not valid',
  invalidBody: 'It may be incomplete. Open the link in our email again, or reply to that email and we will help.',
  invalidShort: 'Open the link in our email again, or reply to that email and we will help.',
  openRoles: 'Open roles',
  // booking the call (0173)
  hi: (name: string) => `Hi ${name}`,
  callDone: 'Your interview call has taken place. We will write to you with our decision.',
  cannotBook: 'This link cannot book a call. If you think this is a mistake, reply to our email.',
  yourCall: (name: string) => `Your interview call, ${name}`, bookCall: (name: string) => `Book your interview call, ${name}`,
  bookLead: (role: string, remote: boolean) => `${role}. About 15 minutes. Times are Toronto time${remote ? ', with Manila time beside them' : ''}.`,
  inManila: (t: string) => `(${t} in Manila)`, manila: 'Manila', yourCallMark: 'your call',
  videoCall: 'Video call:', videoOpen: 'Open it a minute before the time.', videoInEmail: 'A video call: the link is in your email.',
  phoneCall: (last: string) => `We will call you at the number ending ${last || 'on your application'}.`,
  cancelCall: 'Cancel the call', moveHint: 'To move it, pick another time below and confirm.',
  cancelAsk: 'Cancel your interview call? You can book another time from this page.',
  noTimes: "No call times are open right now. We'll email you as soon as new times open.",
  booking: 'Booking', chooseTime: 'Choose a time', moveTo: 'Move to', book: 'Book', pickFirst: 'Pick one first',
  moved: 'Moved. We emailed you the new time.', booked: 'Booked. We emailed you the details.', cancelled: 'Cancelled. You can book another time below.',
  // confirming the call (0229)
  confirmTitle: 'Confirm your interview call',
  confirmBody: 'Press the button to keep your call. A call that is not confirmed in time is cancelled, so another candidate can have the time.',
  confirm: 'Confirm my call', confirming: 'Confirming',
  confirmed: 'Thank you: your call is confirmed. Join the video call at the time from the link in our email.',
  seeOrChange: 'See or change your call',
  // the Sales referral (3191)
  salesIn: (name: string) => `You are in for Sales, ${name}`,
  salesOpen: 'Your video interview is open: it takes about 10 minutes.', salesDone: 'Your interview is done: we email you the result.', salesNext: 'We email you the next step.',
  startInterview: 'Start the interview',
  salesJoin: (name: string) => `${name}, join our Sales team`,
  salesApplied: (role: string | null) => `You applied for ${role ?? 'a role'} with us. We think you would do well as our`,
  salesOneClick: 'One click is all: we use what you already sent us (no new form) and your video interview opens straight away. We also email you the link.',
  salesYes: 'Yes, put me in Sales', salesNot: 'Not for you? There is nothing to do.',
  // the AI interview (0380)
  interviewClosed: 'This interview is closed', interviewClosedBody: 'Your application has moved on. We have emailed you about it.',
  expiredTitle: 'This interview link has expired',
  expiredRenew: (answered: boolean) => `No problem: open a new link and do the interview now. It takes about 10 minutes${answered ? ', and it picks up where you left off' : ''}.`,
  renew: 'Open a new link and start now', expiredAsk: 'If you still want the role, reply to our email and we will send you a new one.',
  doneTitle: (name: string) => `Thank you, ${name}. Your interview is done.`,
  doneLead: 'Your answers are scored against the role. We will write to you with the next step within two days.', doneClose: 'You can close this page.',
  introTitle: (name: string) => `Your interview, ${name}`,
  introLead: (n: number, minutes: number, by: string) => `${n} questions, about ${minutes} minutes, on video. Do it now or any time before ${by}.`,
  prescreen: 'This interview is the pre-screen to our training academy, and the bar is high: give real examples with names, numbers and what you said. Pass it and your training starts right away.',
  stepCheck: 'First we check your camera and microphone.',
  stepAsk: (mins: string) => `Each question is shown and read aloud. Then you have ${mins} to answer: press Record when you are ready and speak to the camera, as you would on a video call.`,
  stepStop: (allowed: number) => `Recording stops by itself when the time is up, and your answer is sent. ${allowed > 0 ? `You can record an answer again ${allowed === 1 ? 'once' : `${allowed} times`}.` : 'Each answer is recorded once, so take a moment to think before you press Record.'}`,
  quiet: 'Find a quiet, well lit place. Some answers get a short follow-up question. If you leave, open the same link to carry on where you stopped.',
  privacy: 'Privacy policy', agreeVideo: 'I agree to the video recording',
  videoOnly: 'This interview is answered on video only. If it still does not work, switch to another phone, computer or browser and open the same link again: you carry on where you stopped.',
  // the interview call (5010)
  callTitle: 'Your interview call', callTitleName: (name: string) => `Your interview call, ${name}`,
  callWords: {
    used: 'This link was already opened in another browser. Open it on the device you first used, or reply to your booking email and we will send a new one.',
    replaced: 'This link was replaced: your call was moved or cancelled. Use the link in your newest email.',
    not_booked: 'This call is no longer booked. Book another time from your booking link.',
    over: 'This call has ended. If you missed it, reply to your booking email.',
    early: 'It is too early: the call opens 15 minutes before it starts.',
    not_found: 'This link is not valid. Open the link in our email again.',
    bad_session: 'Your browser blocked the call\'s cookie. Allow cookies for carmacars.ca and try again.'
  } as Record<string, string>,
  opensAt: (at: string) => ` It opens at ${at}.`,
  noMedia: 'The call in the site is not available right now: we will call you or email you a link.',
  joinHint: 'Use a phone or a computer with a camera, in a quiet place. Your browser asks for the camera and the microphone: allow both. This link works in one browser only.',
  join: 'Join the call', moveOrCancel: 'Move or cancel the call'
};
