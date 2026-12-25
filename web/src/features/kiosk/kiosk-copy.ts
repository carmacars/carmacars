// The customer tablet's words, one set for the website and the app (REQ-1306).
export const KIOSK = {
  hello: 'Welcome', line: 'Pick a car, choose your dates and send your request here.', start: 'Tap to start',
  pick: 'Pick your car', cars: 'All cars', again: 'Start again', staff: 'Staff',
  againTitle: 'Start again?', againBody: 'This clears what you typed.', againYes: 'Clear and start again', againNo: 'Keep going',
  thereTitle: 'Still there?', thereBody: (s: number) => `This screen clears in ${s} second${s === 1 ? '' : 's'}.`, thereYes: 'I am still here',
  sentTitle: (first: string) => (first ? `Thank you, ${first}` : 'Thank you'), sentBody: 'Our team has your request and makes your offer now. You accept it yourself from our email or text.',
  number: 'Your request', done: 'Done', close: 'Close', readFail: 'This page did not load. Ask our team for a copy.',
  modeTitle: 'Customer tablet', modeBody: 'Starting signs you out on this device. Customers see only the request form until a staff member signs in again.',
  modeBodyApp: 'Customers see only the cars and the request form. To leave, tap Staff on the first screen and unlock this device.', staffOnly: 'Only our team can start the customer tablet.',
  modeStart: 'Start customer tablet', modeStarting: 'Starting', modeKeep: 'Back to customers', modeLeave: 'Leave customer tablet', back: 'Back'
} as const;
