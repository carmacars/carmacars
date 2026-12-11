import { useApp } from '@/app-state';
import type { AgreementBlock } from '@/shared';
import type { AccBlock } from '@/logic/account/shared';
import type { EsignCall, EsignState } from '@/ui/renter/esign';
import type { SignStage } from '@/logic/esign';

// The signing steps of a link page (a new agreement version, an additional driver, another Owner): the same session as
// the website's EsignFlow for that link, run by the renter's EsignSteps; the token is the key.
export type LinkSign = { view: EsignState; stage: SignStage; path: string | null };

export function useLinkEsign(kind: 'version' | 'driver' | 'cosigner', token: string): EsignCall {
  const { api } = useApp();
  return (body) => api.call('link.esign', { body: { kind, token, op: body.op, session: body.session, channel: body.channel, code: body.code, step: body.step as never, inPerson: undefined } }) as never;
}

/** The server's document blocks as the agreement reader draws them. */
export const asBlocks = (b: AccBlock[] | undefined): AgreementBlock[] => (b ?? []) as AgreementBlock[];

/** The drawn signature's stored file, when the signature was drawn on this screen. */
export const drawnPathOf = (s: LinkSign | null) => (s && s.view.signature === 'drawn' ? s.path ?? undefined : undefined);
