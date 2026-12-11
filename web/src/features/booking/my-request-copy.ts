// The words of /my-request (what was started on this device), once for the website and the app (REQ-844). No imports.
export const MYREQ = {
  crumb: 'Your request', emptyH1: 'Nothing started on this device.', emptyLead: 'Sign in to see your trips, or pick a car to start a request.', find: 'Find a car', signIn: 'Sign in',
  hi: (first: string) => `Hi ${first}, here is what you started.`, lead: 'Saved on this device. You do not need a password to carry on here.',
  notSent: 'Not sent yet', aRequest: 'A booking request', carryOn: 'Continue the request'
} as const;
