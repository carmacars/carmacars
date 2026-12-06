'use server';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/features/forms/schemas';
import { ownerStepsHint, type WitnessForm, type WitnessSignInput } from '@/features/owner/witness-sign';
import { requireOwnerUser } from '@/server/owner/data';
import { signDocument } from '@/server/sign-requests';
import { fail } from './common';

// Form C (the legal review, migration 0053) and Form D (0720) signed on screen: the owner's signature (the signing session
// of 0193: the database checks the signature against it), Form C's initials and acknowledgments, and the witnesses' typed
// names and statements (one for C, two for D), recorded together. Part 2 of Form D is signed for CarmaCars from its stored
// signatures. The database checks every one again.
export async function signWitnessForm(form: WitnessForm, id: string, sha: string, input: WitnessSignInput): Promise<ActionResult<{ next: string }>> {
  try {
    const user = await requireOwnerUser();
    const e = input.esign;
    const drawnPath = e?.method === 'drawn' && e.drawnPath ? e.drawnPath : undefined;
    const typedName = e?.method === 'typed' && e.typedName?.trim() ? e.typedName.trim() : undefined;
    if (!e?.session || (!drawnPath && !typedName)) return { ok: false, code: 'invalid', message: 'Check the highlighted part.', fieldErrors: { signature: `Finish the owner's signing steps: ${ownerStepsHint(form)}.` } };
    const [w1, w2] = input.witnesses;
    await signDocument(user.id, form === 'C'
      ? { id, sha, typedName, drawnPath, initials: /^[A-Za-z]{1,4}$/.test(input.initials?.trim() ?? '') ? input.initials!.trim() : 'X', consent: 'I sign Form C electronically, in the presence of my witness.',
          extra: { witness_name: w1, witness_statement: input.statement, acknowledgments: input.acknowledgments ?? [] } }
      : { id, sha, typedName, drawnPath, consent: 'I sign Form D electronically, in the presence of my two witnesses.',
          extra: { witness_name: w1, witness_2_name: w2, witness_statement: input.statement, witness_2_statement: input.statement } });
    for (const p of ['/owner', '/owner/documents', '/owner/sign']) revalidatePath(p);
    return { ok: true, data: { next: `/owner/documents?signed=${form.toLowerCase()}` } };
  } catch (e) { return { ...fail(e), ...(e instanceof Error ? {} : { message: 'Something went wrong. Try again.' }) }; }
}
