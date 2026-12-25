// REQ-1309: what can go wrong in the card window, as staff read it. The browser sends the key, never its own words.
export const PAY_TROUBLE = {
  not_loaded: 'The card form did not load',
  empty: 'The card window stayed empty',
  refused: 'The card was refused or the card window gave an error',
  not_recorded: 'The card window said paid, but the payment was not confirmed'
} as const;
export type PayTrouble = keyof typeof PAY_TROUBLE;
