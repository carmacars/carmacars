// The booking page's message box, opened from a link with ?ask=: the first words of the message (the site's booking
// page and the app's trip chat). No imports: the app reads this file as it is.
export const ASK: Record<string, string> = {
  driver: 'I would like to add a driver to this booking. Their name: ',
  problem: 'I have a problem with the car: ',
  extend: 'I would like to keep the car longer, until: ',
  // REQ-1314: what renters wrote to us most after the booking
  here_pickup: 'I am here for the pickup. You can find me at: ',
  here_return: 'I am here to return the car. The car is parked at: ',
  deposit: 'What is my deposit still waiting for?',
  deposit_email: 'Please send my deposit by e-Transfer to this email: ',
  charge: 'I have a question about this charge: '
};
