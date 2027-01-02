import 'server-only';
import { legalValues, renderLegal } from './render';
import { getTokens } from '@/lib/site';

// /delete-account (REQ-1122): the public address Google Play asks for, for a person with or without the app. It says what
// the request does (the Admin's task of app.request_account_deletion: a person deletes, nothing by itself) and keeps to the
// privacy policy's table of how long each record stays.
const TEXT = `### With the app or the website
- Sign in to the {{brand}} app or to carmacars.ca.
- Open your profile (in the app, the Account tab).
- Choose **Delete my account**, then confirm. You can take the request back until it is done.
### Without the app
- Removing the app does not delete your account.
- Sign in at carmacars.ca and follow the same steps, or email {{contactEmail}} from the address of your account and ask us to delete it. We may ask you to confirm it is you.
### How long it takes
We settle anything still open (a rental, a deposit, money owed either way), delete the account and email you within 30 days. If you work for {{brand}}, ask your manager: an Admin closes staff accounts.
### What we delete
- Your sign-in and your profile.
- Your licence and selfie photos.
- Your alerts on your phones and computers.
- Your marketing choices.
### What we keep, and for how long
- Rental agreements (with the licence details written in them), receipts, statements, payment, owner and tax records, condition reports and messages: 7 years.
- Calls, texts and live chats: with your rental records if you are a customer, otherwise 12 months.
- Location and other data from the tracker in our cars: 12 months.
We keep something longer only while a claim, a dispute, an unpaid amount or a legal duty needs it. Then we delete it or take your name off it.`;

export async function deleteAccountHtml(): Promise<string> {
  const [v, t] = await Promise.all([legalValues(), getTokens()]);
  return renderLegal(TEXT, { ...v, brand: t.brand ?? 'CarmaCars' });
}
