'use client';
import { useState } from 'react';
import { CardPayForm, type CardPayActions } from '@/features/money/CardPayForm';
import { fakeConfirmOwnerCard, finishOwnerCard, startOwnerCard } from '@/server/actions/owner';
import { OWNER_CARD } from '@/features/app-words/owner-money';

// Banking > Save a card (REQ-928): the shared card form (built once, REQ-791) with the owner's set-up actions. Nothing is
// charged now: CarmaCars charges this card for an invoice (an Admin, once per invoice) and the owner is emailed each time.
const ACTIONS: CardPayActions = { start: startOwnerCard, fakeConfirm: fakeConfirmOwnerCard, finalize: finishOwnerCard };

export function OwnerCardForm({ replace }: { replace: boolean }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)} data-testid="owner-card-open">{replace ? OWNER_CARD.replace : OWNER_CARD.add}</button>;
  return <CardPayForm number="card" id="card" amountCents={0} page="/owner/account" actions={ACTIONS} lead={OWNER_CARD.lead} submitLabel={OWNER_CARD.save} noMoney={OWNER_CARD.notSaved}
    doneHref="/owner/account?tab=banking&card=saved" />;
}
