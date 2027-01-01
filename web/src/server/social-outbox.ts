import 'server-only';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { sendMetaReply } from '@/integrations/meta-messaging';
import { sendWhatsapp } from '@/integrations/whatsapp';
import { sendSocialOutbox, type Cfg, type SocialRow } from './social-outbox-send';

// REQ-1229 (7339): the phone job sends the queued WhatsApp, Instagram and Messenger answers.
const SR = { role: 'service_role' as const };

export function runSocialOutbox(): Promise<{ sent: number; failed: number }> {
  return sendSocialOutbox({
    claim: async () => ((await rpc('server_social_outbox_claim', { p_limit: 10 }, SR)) ?? []) as unknown as SocialRow[],
    cfg: async () => (await rpc('server_meta_messaging', {}, SR).catch(() => null)) as unknown as Cfg | null,
    done: async (id, ok, error) => { await rpc('server_social_outbox_done', { p_id: id, p_ok: ok, p_error: error ?? undefined }, SR); },
    meta: sendMetaReply,
    whatsapp: (o) => sendWhatsapp({ key: env().TELNYX_API_KEY, ...o }),
  });
}
