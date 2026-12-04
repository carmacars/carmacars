import { Card, t } from '@/features/admin/ui';

// Settings > Usage (r48 part AI, migration 3095; REQ-732): the server's own models are the only AI of the site. Per feature:
// the provider of its last call and its calls of the last 7 days. The models are "warming up" until downloaded and checked.
// Older rows may still name Workers AI or Gemini: they are counted under "Earlier providers".
export interface AiProvidersData {
  local: { text: boolean; vision: boolean; speech: boolean; text_model: string | null; vision_model: string | null; speech_model: string | null; detail: string | null; at: string; fresh: boolean } | null;
  features: Array<{ purpose: string; label: string; kind: 'text' | 'vision' | 'speech'; last_provider: string | null; last_ok: boolean | null; last_at: string | null;
    week: { workers_ai?: number; local: number; gemini?: number; claude?: number }; failed_week: number }>;
}

export const PROVIDER: Record<string, string> = { workers_ai: 'Workers AI (earlier)', local: 'Server model', gemini: 'Gemini (earlier)', claude: 'Claude (earlier)', none: 'None connected' };
const label = (f: { label: string; purpose: string }) => (f.label && f.label !== f.purpose ? f.label : f.purpose.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));
const n = (v: number) => Math.round(v).toLocaleString('en-US');
const state = (on: boolean | undefined, fresh: boolean | undefined) => (!fresh ? 'not seen in the last 15 minutes' : on ? 'ready' : 'warming up');

export function AiProviders({ ai }: { ai: AiProvidersData }) {
  const l = ai.local;
  return (
    <Card title="AI by feature" id="usage-ai-providers" testId="usage-ai-providers"
      aside={<span className="small" data-testid="usage-ai-local-state">{l ? `Server models: ${l.fresh && (l.text || l.vision || l.speech) ? 'on' : 'warming up'}` : 'Server models: not set up here'}</span>}>
      <p className="small" style={{ maxWidth: '52rem' }}>Every AI feature runs only on the models on CarmaCars&apos; own server: free, private, and slow because they run on the CPU. A person&apos;s request (chat, the assistant, a screen waiting)
        goes first; the rest waits in line and may take minutes. Nothing is sent to any other AI provider.</p>
      {l && (
        <dl className="pt-dl ad-kv" data-testid="usage-ai-local">
          <div><dt>Text model</dt><dd data-testid="usage-ai-local-text">{l.text_model ?? 'not set'}: {state(l.text, l.fresh)}</dd></div>
          <div><dt>Vision model</dt><dd data-testid="usage-ai-local-vision">{l.vision_model ?? 'not set'}: {state(l.vision, l.fresh)}</dd></div>
          <div><dt>Speech to text</dt><dd data-testid="usage-ai-local-speech">{l.speech_model ?? 'whisper.cpp'}: {state(l.speech, l.fresh)}</dd></div>
          <div><dt>Checked</dt><dd>{t(l.at)}{l.detail && l.detail !== 'ready' ? ` (${l.detail})` : ''}</dd></div>
        </dl>)}
      <div className="table-scroll ad-scroll" tabIndex={0} role="region" aria-label="AI providers by feature">
        <table className="ad-table ad-table--dense" data-testid="usage-ai-providers-table">
          <thead><tr><th scope="col">Feature</th><th scope="col">Last call</th><th scope="col" className="num">Server, 7 days</th>
            <th scope="col" className="num">Earlier providers, 7 days</th><th scope="col" className="num">Failed, 7 days</th></tr></thead>
          <tbody>
            {ai.features.map((f) => (
              <tr key={f.purpose} data-testid={`usage-ai-provider-${f.purpose}`}>
                <td>{label(f)}</td>
                <td className="small" data-testid={`usage-ai-provider-${f.purpose}-last`}>{f.last_provider ? `${PROVIDER[f.last_provider] ?? f.last_provider}${f.last_ok ? '' : ' (failed)'}${f.last_at ? `, ${t(f.last_at)}` : ''}` : 'No call yet'}</td>
                <td className="num">{n(f.week.local)}</td><td className="num">{n((f.week.workers_ai ?? 0) + (f.week.gemini ?? 0) + (f.week.claude ?? 0))}</td><td className="num">{n(f.failed_week)}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
