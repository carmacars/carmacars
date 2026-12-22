// The discount games' words, once for the website (GamePopup.tsx, BookingGame.tsx) and the app's request form (REQ-844,
// apps/carmacars-native/src/ui/book/games). No imports: the app reads this file as it is.

/** Each game's heading and its line before Play now (the keys are rules.ts GameKind). */
export const GAME_WORDS = {
  wheel: { title: 'Spin to win', pitch: 'Every spin wins a discount on your rental.' },
  scratch: { title: 'Scratch to win', pitch: 'Scratch the card. Every card wins a discount.' },
  blackjack: { title: 'Beat the dealer', pitch: 'One quick hand of blackjack. Win or lose, you get a discount.' },
  cups: { title: 'Find the ball', pitch: 'Watch the cups, then pick one. Every cup hides a discount.' },
  plinko: { title: 'Drop to win', pitch: 'Drop the disc. Every slot is a discount.' },
  pack: { title: 'Rip the pack', pitch: 'Tear open the CarmaCars pack. The last card is your discount.' },
  coin: { title: 'Flip to win', pitch: 'Call heads or tails. Every flip wins a discount.' },
  dice: { title: 'Roll to win', pitch: 'Roll the dice. Every roll wins a discount.' },
  slots: { title: 'Pull to win', pitch: 'Pull the lever on the CarmaCars slot machine. Every spin wins a discount.' },
  drop: { title: 'Prize drop', pitch: 'Turn the handle for a prize capsule. Every capsule holds a discount.' },
  mystery: { title: 'Pick a box', pitch: 'Pick one of three mystery boxes. Every box holds a discount.' },
  jar: { title: 'Guess the cookies', pitch: 'Guess how many cookies are in the jar. Every guess wins a discount.' },
  pump: { title: 'Fill it to $100', pitch: 'Stop the pump on exactly $100.00 to win a discount. It is a game of skill: the meter speeds up, slows down and can jump near the end. One cent over or under and this game has no prize.' }
} as const;

/** The card's short terms; the full prize list and chances are in the Terms (the server's app.game_terms_text). */
export const SHORT_TERMS = 'Chances differ by prize. Off the rental charge, one use on one booking.';

/** The offer in the request-to-book form (add-ons and review steps). */
export const GAME_OFFER = {
  title: 'Play for a discount on this booking',
  body: 'One quick game for a discount off the rental charge. Skip it and nothing changes.',
  play: 'Play',
  savedBody: 'Put it on this booking: the discount comes off the rental charge.',
  useIt: 'Use it',
  no: 'No thanks',
  won: (code: string) => `Your game code ${code} is on this booking`
} as const;
