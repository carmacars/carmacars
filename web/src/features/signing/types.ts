// The signing session as the page sees it (migration 0154, app.esign_view): a rental agreement signature, and since 0193
// every other signature (documents in a portal, another Owner's link).
/** A document signed in a portal (0193): the owner's agreement or schedule ("packet", ref its key), a document sent to
 *  sign ("request", ref the sign_requests id), an updated Vehicle Schedule ("schedule_change", ref the change id), a government form ("govform", ref the form's id, 1000). */
export interface EsignDoc { kind: 'packet' | 'request' | 'schedule_change' | 'govform' | 'partner_booking'; ref: string; sha: string; title: string }
export type EsignContext =
  | { kind: 'renter'; number: string }
  | { kind: 'driver'; token: string }
  | { kind: 'in_person'; booking: string; signer: string }
  | { kind: 'amendment'; number: string; requestId: string }
  | { kind: 'version'; token: string; inPerson?: boolean }
  | { kind: 'documents'; docs: EsignDoc[]; role: 'owner' | 'partner' | 'investor' | 'staff' }
  | { kind: 'cosigner'; token: string };

export interface EsignView {
  id: string; context: string; signer_name: string; signer_role: string; method: 'remote' | 'in_person';
  channels: Array<{ channel: 'sms' | 'email'; to: string }>; code_sent_to: string | null; verified: boolean; viewed: boolean;
  /** 0186: Program settings ask for the one-time code (off by default: the code is optional) */
  code_required: boolean;
  required_initials: string[]; required_consents: string[]; initials: string[]; consents: string[]; signature: 'drawn' | 'typed' | null;
  signed: boolean; ready: boolean;
  /** 0212: the channel offered first (text when a mobile is on file), and whether email is at its limit (the code by email waits) */
  default_channel?: 'sms' | 'email' | null; email_held?: boolean;
  /** what this signer had already done that the steps above do not carry (the session's own, this signer only) */
  kept?: { full_name: string | null; signature_png: string | null; initials_png: string | null } | null;
  /** the stored key of the drawn signature (sent back by the sign button) */
  path?: string;
  licence: { licence_front?: string | null; licence_back?: string | null; selfie?: string | null; verified?: boolean; expiry?: string | null; complete?: boolean } | null;
}

/** What the sign button sends once the session is ready. */
export interface EsignReady { session: string; method: 'drawn' | 'typed'; drawnPath?: string; typedName?: string }

/** REQ-671: the first signing step still missing: what to do, and the id of the element on the page that holds it. */
export interface EsignMissing { text: string; target: string | null; /** nothing to do but wait: the last step is on its way */ saving?: boolean }
