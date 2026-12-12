/** REQ-980: who sent a message or made a call, with their position ("Syed A., Sales"). One component for every inbox, conversation and timeline. */
export function sentByWords(kind: 'call' | 'message', by: string | null | undefined): string | null {
  const who = (by ?? '').trim();
  return who ? `${kind === 'call' ? 'Called' : 'Sent'} by ${who}` : null;
}

export function SentBy({ kind, by }: { kind: 'call' | 'message'; by: string | null | undefined }) {
  const words = sentByWords(kind, by);
  return words ? <span className="sent-by small muted" data-testid="sent-by">{words}</span> : null;
}
