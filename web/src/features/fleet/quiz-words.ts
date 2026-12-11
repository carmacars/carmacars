// The which-car quiz's words (REQ-849), once for the website's FleetQuiz and the app's Cars tab (REQ-844). No imports.
import type { Quiz } from './quiz';

export type QuizOpt = [string | number, string];
export const QUIZ_QUESTIONS: { key: keyof Quiz; label: string; opts: QuizOpt[] }[] = [
  { key: 'budget', label: 'What is your budget a day?', opts: [[50, 'Up to $50'], [75, 'Up to $75'], [100, 'Up to $100'], [150, 'Up to $150'], [0, 'No limit']] },
  { key: 'age', label: 'How old is the driver?', opts: [['u21', '18 to 20'], ['u25', '21 to 24'], ['25', '25 or older']] },
  { key: 'seats', label: 'How many seats do you need?', opts: [['any', 'Up to 4'], ['5', '5 or more'], ['7', '6 or more']] },
  { key: 'fuel', label: 'Which fuel?', opts: [['any', 'No preference'], ['efficient', 'Fuel efficient (hybrid or electric)'], ['electric', 'Electric only'], ['gas', 'Gas only']] },
  { key: 'trans', label: 'Which gearbox?', opts: [['any', 'No preference'], ['Automatic', 'Automatic'], ['Manual', 'Manual']] },
  { key: 'use', label: 'What is the trip?', opts: [['any', 'Anything'], ['city', 'City driving'], ['highway', 'Long drives'], ['family', 'Family or group'], ['cargo', 'Moving or lots of bags'], ['treat', 'A special treat']] }
];
export const QUIZ = { open: 'Not sure? Take the quiz: which car should I rent?', title: 'Which car should I rent?', reset: 'Reset', go: 'Show my cars', close: 'Close' };
