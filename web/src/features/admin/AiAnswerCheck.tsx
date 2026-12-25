'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { DateInput } from '@/components/DateInput';
import { AI_ENGINES, AI_PROMPTS } from '@/features/accident-help/prompts';
import { recordAiAnswerCheck } from '@/server/actions/ai-answer-check';

// Admin > Settings > Search > AI answers (REQ-1188): after asking an engine the 30 prompts, tick the answers that named CarmaCars.
export function AiAnswerCheck({ today }: { today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [engine, setEngine] = useState<string>(AI_ENGINES[0]![0]);
  const [day, setDay] = useState(today);
  const [cited, setCited] = useState<number[]>([]);
  const [msg, setMsg] = useState('');
  return (
    <form className="stack" noValidate aria-label="Record an AI answer check" data-testid="ai-check-form" onSubmit={(e) => {
      e.preventDefault();
      start(async () => { const r = await recordAiAnswerCheck(engine, day, cited); setMsg(r.ok ? `Saved: ${cited.length} of ${AI_PROMPTS.length} answers named us.` : r.message); if (r.ok) { setCited([]); router.refresh(); } });
    }}>
      <div className="adm-fields">
        <div className="field adm-field"><label className="label" htmlFor="aic-e">Engine</label>
          <select className="input" id="aic-e" value={engine} onChange={(e) => setEngine(e.target.value)}>{AI_ENGINES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field adm-field"><label className="label" htmlFor="aic-d">Day asked</label><DateInput className="input" id="aic-d" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></div>
      </div>
      <p className="small muted">Ask each question as written, then tick the ones where the answer named CarmaCars.</p>
      <ol className="stack">{AI_PROMPTS.map((q, i) => (
        <li key={q}><label className="row"><input type="checkbox" checked={cited.includes(i + 1)} onChange={(e) => setCited((c) => (e.target.checked ? [...c, i + 1] : c.filter((n) => n !== i + 1)))} /><span className="small">{q}</span></label></li>))}</ol>
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending}>{pending ? 'Saving' : 'Save this run'}</button>{msg && <span className="small" role="status">{msg}</span>}</div>
    </form>
  );
}
