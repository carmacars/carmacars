// The words of the date range field (DateRange), the calendar (Calendar) and the home search (SearchForm), once for the
// website and the app (REQ-844). No imports: the app reads this file as it is.
export const DATE_RANGE = {
  pickupDate: 'Pickup date', returnDate: 'Return date', addDate: 'Add date', dialog: 'Choose pickup and return dates',
  clear: 'Clear dates', done: 'Done'
} as const;
export const CAL = {
  dow: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
  legend: ['Your dates', 'Not available', 'Part of the day', 'Available'],
  prev: 'Previous month', next: 'Next month'
} as const;
export const SEARCH = {
  label: 'Find a car', pickupTime: 'Pickup time', returnTime: 'Return time', mode: 'Pickup or delivery',
  collect: 'I’ll collect it', deliver: 'Deliver it to me', go: 'Show cars',
  noReturn: 'Add a return date, or clear the dates to see every car.'
} as const;
