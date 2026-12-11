// The vehicle pages' lead form words (LeadForm.tsx), shared with the app's form (server/mobile/seo-b/forms.ts vehicleForm). No imports.
export type LeadKind = 'buyer' | 'finance' | 'detailing' | 'bodyshop' | 'auto_service';
export const LEAD_BUTTON: Record<LeadKind, string> = { buyer: 'Find me this car', finance: 'Send my question', detailing: 'Request detailing', bodyshop: 'Request the repair', auto_service: 'Request it' };
/** Budget and the buying timeline for buying and financing; what needs doing and a service timeline for the rest. */
export const leadMoney = (kind: LeadKind) => kind === 'buyer' || kind === 'finance';
export const LEAD_LABELS = { name: 'Your name', email: 'Email', phone: 'Phone', budget: 'Budget', note: 'What needs doing', whenBuy: 'When do you want to buy?', when: 'When?' };
/** The timeline choices in the web form's order: [value, words]. */
export const leadTimeline = (money: boolean): Array<[string, string]> => [...(money ? [] : [['week', 'This week'] as [string, string]]),
  ['now', money ? 'Now' : 'As soon as possible'], ['month', 'Within a month'], ['three', 'Within three months'], ['later', 'Later']];
export const LEAD_SENT = { title: 'Thanks. We have your request.', body: 'Someone from our team replies within one business day.' };
