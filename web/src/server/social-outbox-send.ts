import type { MetaChannel } from '../integrations/meta-messaging.ts';

// REQ-1229 (7339): answers the role agents (or staff) queued on WhatsApp, Instagram and Messenger, sent through Meta from
// the phone job. The database claims each row and records sent or failed (3 tries, then a cs To do).
export interface SocialRow { id: string; channel: MetaChannel; to: string; body: string; template?: string | null; params?: string[] | null }
export interface Cfg { graph_version: string; page_token: string | null; whatsapp_phone_id: string | null }
export interface SocialDeps {
  claim: () => Promise<SocialRow[]>;
  cfg: () => Promise<Cfg | null>;
  done: (id: string, ok: boolean, error: string | null) => Promise<void>;
  send: (o: { channel: MetaChannel; to: string; text: string; version: string; pageToken?: string | null; whatsappToken?: string | null; whatsappPhoneId?: string | null; template?: string | null; params?: string[] | null }) => Promise<{ ok: boolean; error?: string }>;
  whatsappToken: string | null;
}

export async function sendSocialOutbox(d: SocialDeps): Promise<{ sent: number; failed: number }> {
  const rows = await d.claim();
  if (!rows.length) return { sent: 0, failed: 0 };
  const cfg = await d.cfg();
  let sent = 0, failed = 0;
  for (const r of rows) {
    const res = cfg
      ? await d.send({ channel: r.channel, to: r.to, text: r.body, version: cfg.graph_version, pageToken: cfg.page_token,
                       whatsappToken: d.whatsappToken, whatsappPhoneId: cfg.whatsapp_phone_id, ...(r.template ? { template: r.template, params: r.params } : {}) })
      : { ok: false, error: 'Meta is not set up' };
    await d.done(r.id, res.ok, res.ok ? null : res.error ?? 'not sent');
    if (res.ok) sent++; else failed++;
  }
  return { sent, failed };
}
