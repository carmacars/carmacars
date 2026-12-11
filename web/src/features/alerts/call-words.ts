// The words of /alerts/call (the Call button of a staff phone alert, 0466). No imports: the website's page and the
// native app's screen (REQ-844) read this one copy.
export const ALERT_CALL = { title: 'Call', call: (to: string) => `Call ${to}`, none: 'This alert has no number to call.', back: 'Back to Alerts' } as const;
