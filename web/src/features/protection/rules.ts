// Change protection (2541): the coverage order and its words, shared by the booking page and the app (REQ-844). No imports.
export const TITLE: Record<1 | 2 | 3, string> = { 1: 'Own insurance (OPCF 27)', 2: 'Credit card coverage', 3: 'Protection Plan' };
export interface CardCheck { result: 'covered' | 'not_covered' | 'review'; card_id: string | null; message: string }
/** The coverage order (2541), the same words as app.coverage_choice_problem: card coverage only with a card from the list that
 *  covers the car and the promise to pay with it; OPCF 27 only with the promise to upload the policy; otherwise the plan. */
export function coverageChoiceProblem(option: number, check: CardCheck | null, cardAck: boolean, opcfAck: boolean): string | null {
  if (option === 2 && (!check || !check.card_id)) return 'Pick your credit card from the list to check its rental car coverage first';
  if (option === 2 && check && check.result !== 'covered') return `${check.message || 'That card does not cover this car.'} Credit card coverage needs a card on our list that covers this car: choose OPCF 27 on your own auto policy, or the Protection Plan.`;
  if (option === 2 && !cardAck) return 'Tick that you will pay for the rental with this card: its coverage counts only on the card that paid';
  if (option === 1 && !opcfAck) return 'Tick that you will upload your auto policy with the OPCF 27 endorsement (the pink slip and the endorsement page)';
  return null;
}
export const CARD_ACK = 'I will pay for this rental with this credit card. I understand its coverage counts only on the card that paid.';
export const OPCF_ACK = 'I will upload my auto policy: the pink slip and the OPCF 27 endorsement page. The car is not handed over until it is approved.';
