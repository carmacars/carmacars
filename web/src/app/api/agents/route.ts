import { NextResponse } from 'next/server';
import { realUser } from '@/server/portal/data';
import { foreignOrigin } from '@/lib/security/same-origin';
import { assertAdmin } from '@/server/admin/data';
<<<<<<< HEAD
import { agentActionUndo, agentAsk, agentTell, agentCancel, agentKnowledge, agentReview, agentSetRole, agentSetup, agentUndo, agentWaContactSave } from '@/server/agents';
=======
import { agentActionUndo, agentAsk, agentTell, agentCancel, agentReview, agentSetName, agentSetRole, agentSetup, agentUndo, agentWaContactSave } from '@/server/agents';
>>>>>>> 23c5cabbeeae06b4fbe19ce4ad5a799b1e4df668
import { AGENT_ROLES } from '@/features/agents/model';

// REQ-781 (6150): the Agents pages' actions (Admin and staff). The database decides who may do what: staff ask and cancel
// their own requests; an Admin also sets up the agents, retries and undoes.
export const dynamic = 'force-dynamic';
const H = { 'cache-control': 'no-store' };
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403, headers: H });
  const user = await realUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401, headers: H });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ ok: false, message: 'Send JSON.' }, { status: 400, headers: H });
  try {
    switch (b.action) {
      case 'ask': { const r = await agentAsk(user.id, str(b.role, 20), str(b.title, 200), str(b.detail, 3000) || null); return NextResponse.json({ ok: true, number: r.number }, { headers: H }); }
      case 'tell': { const r = await agentTell(user.id, str(b.text, 4000), str(b.role, 20) || null); return NextResponse.json({ ok: true, number: r.number, role: r.role }, { headers: H }); }
      case 'cancel': await agentCancel(user.id, str(b.id, 40), false); return NextResponse.json({ ok: true }, { headers: H });
      case 'retry': await agentCancel(user.id, str(b.id, 40), true); return NextResponse.json({ ok: true }, { headers: H });
      case 'undo': { const r = await agentUndo(user.id, str(b.id, 40)); return NextResponse.json({ ok: true, number: r.number }, { headers: H }); }
      // REQ-1341: one agent action put back, previewed first (the Admin's two-step sign-in is checked as on every Admin page)
      case 'undo_preview':
      case 'undo_action': { const r = await agentActionUndo((await assertAdmin()).id, Math.trunc(Number(b.call)) || 0, b.action === 'undo_action'); return NextResponse.json({ ok: true, ...r }, { headers: H }); }
      case 'review_wrong': await agentReview((await assertAdmin()).id, str(b.id, 40)); return NextResponse.json({ ok: true }, { headers: H });
      case 'knowledge': // REQ-1561
        await agentKnowledge((await assertAdmin()).id, b.do === 'add' ? { do: 'add', topic: str(b.topic, 40), ask: str(b.ask, 200), answer: str(b.answer, 500), website: b.website === true } : { do: str(b.do, 5), id: str(b.id, 40) });
        return NextResponse.json({ ok: true }, { headers: H });
      case 'set_role':
        await agentSetRole(user.id, str(b.role, 20), str(b.user, 40) || null, b.enabled === true, str(b.note, 2000) || null, Math.min(Math.max(Number(b.max) || 12, 1), 120));
        if (b.name !== undefined) await agentSetName(user.id, str(b.role, 20), str(b.name, 20), b.shown === true);   // REQ-1558
        return NextResponse.json({ ok: true }, { headers: H });
      case 'wa_contact':
        await agentWaContactSave(user.id, str(b.id, 40) ? { id: str(b.id, 40), active: b.active === true } : { name: str(b.name, 80), phone: str(b.phone, 30) });
        return NextResponse.json({ ok: true }, { headers: H });
      case 'setup': { const r = await agentSetup(user.id, [...AGENT_ROLES]); return NextResponse.json({ ok: true, lines: r.lines }, { headers: H }); }
      default: return NextResponse.json({ ok: false, message: 'Unknown action.' }, { status: 400, headers: H });
    }
  } catch (e) {
    return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Could not do that.' }, { status: 400, headers: H });
  }
}
