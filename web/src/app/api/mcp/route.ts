import { rpc } from '@/lib/db/repo';
import { Lane, RpcError } from '@/lib/db/postgrest';
import { siteUrl } from '@/lib/site';
import { MAX_CLAIM_FILE_BYTES, MAX_VENDOR_FILE_BYTES, TOOLS, bearer, claimFileKind, asksConfirm, normalizeToolArgs, sha256Hex } from '@/features/api-access/tools';
import { CUSTOMER_TOOLS, PARTNER_HOLD_TOOLS, agentFirst, plainHeld, promiseHeld, type MessageFacts } from '@/features/api-access/promises';
import { oneStepHire } from '@/server/hire';
import { bookNowAgreement } from '@/server/book-now';
import { storage } from '@/integrations/storage';
import { MAX_PHOTO_BYTES } from '@/features/returns/claim';
import { airwallexOnly, payments } from '@/integrations/payments';
import { renterCustomer } from '@/integrations/payments/renter-customer';
import { issuingApi } from '@/server/staff-cards';
import { accountView as airwallexAccountView, findAirwallexPayments, payoutOf, untiedWillDo, type AirwallexKnown, type PlanAnswer } from '@/features/api-access/airwallex-inspect';
import { verifiedOf, notCad, notCadWhy } from '@/server/airwallex-untied';
import { settleIntentEvent } from '@/server/intent-events';
import { setupEmail } from '@/server/owner-setup-email';
import { env } from '@/lib/env';
import { door } from '@/server/door';
import { newPayToken, payTokenHash } from '@/server/pay-token';
import { signConnectorFiles } from '@/server/connector-files';
import { sendForSigning } from '@/server/company-documents';
import { COMPANY_DOC_CONNECTOR_MAX_BYTES } from '@/features/company-documents/model';
import { isPdf } from '@/lib/file-sniff';
import { NOTICE_MAX_BYTES, csvSave, csvSetup, noticeFileKind, textSave, type TollSave } from '@/features/tolls/read-file';
import { pickProfile, readText, type Profile } from '@/features/tolls/parse';
import { pdfLines } from '@/features/tolls/pdf-lines';
import { sha256Hex as bytesSha } from '@/server/links';

// The CarmaCars MCP server (release 28, B3; migration 0562): Claude's connector for the owners. Streamable HTTP
// without a stream: each POST is one JSON-RPC message answered with one JSON response. The bearer is an API key from
// Admin > Settings > API access or an access token from the OAuth flow (/oauth/authorize); without one the answer is a
// 401 pointing at the protected resource metadata, which starts Claude's sign-in. Every tool call goes to the database
// (app.api_call), which checks the key, the scope, the Admin role and the rate limit, runs the tool as that person and
// logs it with the values before and after. Nothing here reads or writes data itself.
export const dynamic = 'force-dynamic';
const SR = { role: 'service_role' as const };
interface PayLinkRow { id: string; covers: string; amount_cents: number; booking_id: string; booking_number: string;
  renter: { id: string; legal_name: string; email: string | null; mobile: string | null; customer_id: string | null } }
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const PUBLIC_TOOLS = new Set(['set_setting', 'publish_car', 'unlist_car', 'photo_hide', 'photo_move', 'set_car_rates', 'set_car_fee', 'set_car_status', 'approve_owner_car']);
const BOOK_NOW_TOOLS = ['send_offer', 'create_offer', 'book_offer_now', 'revive_booking'];

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
const reply = (id: Rpc['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
const fail = (id: Rpc['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

function unauthorized(message: string): Response {
  const meta = `${siteUrl()}/.well-known/oauth-protected-resource/api/mcp`;
  return json({ error: 'invalid_token', error_description: message }, 401, { 'www-authenticate': `Bearer resource_metadata="${meta}", error="invalid_token"` });
}

async function callTool(hash: string, name: string, args: unknown, client: string): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  return (await rpc('server_api_call', { p_hash: hash, p_tool: name, p_args: (normalizeToolArgs(args, name) ?? {}) as never, p_client: client }, SR)) as unknown as { ok: boolean; status?: number; result?: unknown; error?: string };
}

export async function GET() {
  // no server-sent stream: every answer comes with its POST
  return new Response(null, { status: 405, headers: { allow: 'POST' } });
}

// REQ-1059 (Dec 12): one key runs at most KEY_CALLS messages at once; the rest wait their turn (up to 30 s), then get a
// 429 to try again. On Dec 12 at 03:29 UTC one key sent dozens of calls at once: 38 ended in statement timeouts or a full
// pool, and staff pages that share the staff pool failed with them.
const KEY_CALLS = 3;
const keyLanes = new Map<string, Lane>();
export async function POST(req: Request) {
  const secret = bearer(req.headers.get('authorization'));
  if (!secret) return unauthorized('Sign in to CarmaCars to connect, or send an API key as a Bearer token.');
  const hash = await sha256Hex(secret);
  let lane = keyLanes.get(hash);
  if (!lane) { lane = new Lane(KEY_CALLS, 30_000); keyLanes.set(hash, lane); }
  try { return await lane.run('connector', () => handle(req, hash)); } catch (e) {
    if (e instanceof RpcError && e.code === '57014' && /connector gave up/.test(e.message)) {
      return json(fail(null, -32002, `Too many calls at once from this key (at most ${KEY_CALLS}): wait for the answers, then try again`), 429, { 'retry-after': '5' });
    }
    throw e;
  } finally {
    // an idle key leaves no lane behind (REQ-1359)
    if (!lane.inUse && !lane.waiting && keyLanes.get(hash) === lane) keyLanes.delete(hash);
  }
}
async function handle(req: Request, hash: string): Promise<Response> {
  const client = (req.headers.get('user-agent') ?? '').slice(0, 64);
  let msg: Rpc;
  try { msg = (await req.json()) as Rpc; } catch { return json(fail(null, -32700, 'Parse error'), 400); }
  if (Array.isArray(msg)) return json(fail(null, -32600, 'Send one message per request'), 400);
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return json(fail(msg?.id, -32600, 'Invalid request'), 400);
  // check the key on every message (whoami is free of scope): a revoked key or a lapsed Admin role stops at once
  const who = await callTool(hash, 'whoami', {}, client);
  if (!who.ok) return who.status === 401 ? unauthorized(who.error ?? 'Not valid') : json(fail(msg.id, -32001, who.error ?? 'Not permitted'), who.status === 429 ? 429 : 403);
  const scopes = ((who.result as { scopes?: string[] } | undefined)?.scopes) ?? [];
  const isNote = msg.id === undefined || msg.id === null;

  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion ?? '');
      return json(reply(msg.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'carmacars', title: 'CarmaCars', version: '1.0.0' },
        instructions: 'CarmaCars car rental, as its Admin: bookings, offers, payments, refunds, returns, cars, rates, listings, owners, statements, invoices, payouts, claims, tolls, expenses, leads, chats, To do\'s, field jobs, staff, onboarding, hiring, supplier quotes, staff bug reports (with their pictures and logs), company documents (Admins only; a text to sign is signed by its signers in Admin) and insurance replacements (list_insurer_rentals, get_insurer_rental; add, change, extend, edit and send the invoice or estimate as versions, record approvals, payments and write-offs; nothing sent to an insurer names CarmaCars). Every write is two calls: first without confirm, which previews what will change and changes nothing; show the preview to the person, and only when they agree call again with the same arguments plus confirm: true and the preview_id. The database checks each action exactly as the Admin screens do. Lists page with next_cursor (up to 200 a page) and hide test records unless include_test. Money out (refunds, deposit releases, payouts, charges) is only prepared as an Admin To do: never done here, except payout_run_release_once, which works once, for one run the owner approved, and issue_payout, one payout at a time, for a key an Admin allowed to send payouts. Every call is logged with the values before and after, as the person whose key it is.'
      }));
    }
    case 'notifications/initialized': case 'notifications/cancelled':
      return new Response(null, { status: 202 });
    case 'ping':
      return json(reply(msg.id, {}));
    case 'tools/list':
      return json(reply(msg.id, { tools: TOOLS.filter((t) => t.scope === 'any' || scopes.includes(t.scope)).map((t) => ({
        name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
        annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: t.destructive ?? false, idempotentHint: t.readOnly, openWorldHint: false }
      })) }));
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      if (!TOOLS.some((t) => t.name === name)) return json(fail(msg.id, -32602, `Unknown tool: ${name}`));
      // r50 (3740): add_car reads the VIN's year, make, model and trim from the decode the site records; decoded here first (vPIC)
      // REQ-1071 (6343): an agent's key is held to the agent limits by the database: tools no agent may use, and previews only for the General Admin agent
      const refused = name === 'whoami' ? null : ((await rpc('server_agent_guard', { p_hash: hash, p_tool: name, p_confirm: asksConfirm(msg.params?.arguments) }, SR)) as unknown as string | null);
      if (refused) return json(fail(msg.id, -32001, refused), 403);
      // REQ-1414: a renter whose booking notes say "Only a person writes to this renter" gets nothing from a role agent
      const person = CUSTOMER_TOOLS.includes(name) ? ((await rpc('server_agent_person_only', { p_hash: hash, p_args: (msg.params?.arguments ?? {}) as never }, SR)) as unknown as string | null) : null;
      if (person) return json(fail(msg.id, -32001, person));
      // REQ-1487: no price, offer or pay link from an agent while staff still have to call the renter's insurer
      const insurer = [...CUSTOMER_TOOLS, 'airwallex_payment_link', 'complete_todo'].includes(name)
        ? ((await rpc('server_agent_insurer_hold', { p_hash: hash, p_tool: name, p_args: (msg.params?.arguments ?? {}) as never }, SR)) as unknown as string | null) : null;
      if (insurer) return json(fail(msg.id, -32001, insurer));
      // REQ-1521: no offer from an agent on a partner's car until an Admin has confirmed that it is free for the dates; the database refuses it too
      const partner = PARTNER_HOLD_TOOLS.includes(name) ? ((await rpc('server_agent_partner_hold', { p_hash: hash, p_tool: name, p_args: (msg.params?.arguments ?? {}) as never }, SR)) as unknown as string | null) : null;
      if (partner) return json(fail(msg.id, -32001, partner));
      // REQ-1409: no message promises free days, a paused charge, a credit or a refund. set_setting is refused to every agent's key and to no Admin's, so it tells which this is.
      const isAgent = async () => Boolean(await rpc('server_agent_guard', { p_hash: hash, p_tool: 'set_setting', p_confirm: true }, SR));
      let read: MessageFacts | undefined;
      const facts = async () => (read ??= (await rpc('server_message_facts', { p_args: (msg.params?.arguments ?? {}) as never }, SR)) as unknown as MessageFacts);
      const held = await promiseHeld(name, msg.params?.arguments, isAgent)
        // REQ-1459: short, our own address, our cars, one text at a time
        ?? await plainHeld(name, msg.params?.arguments, facts, isAgent)
        ?? await agentFirst(name, msg.params?.arguments, async () => Boolean((await facts()).staff), isAgent);
      if (held) return json(fail(msg.id, -32001, held)); // not a 403: the caller must see the reason
      if (name === 'add_car') await decodeForConnector((msg.params?.arguments as { vin?: unknown } | undefined)?.vin);
      let r = name === 'whoami' ? who : await callTool(hash, name, msg.params?.arguments ?? {}, client);
      if (r.status === 401) return unauthorized(r.error ?? 'Not valid');
      // a confirmed hire (0732): the database checked the key, the scope, the preview and the arguments; the hire itself runs
      // here as that Admin (the sign-in is made in the web layer), and its outcome is logged
      const run = r.ok ? (r.result as { run?: string; actor?: string; params?: { id?: string } & Record<string, unknown> } | undefined) : undefined;
      if (run?.run === 'hire' && run.actor && run.params?.id) r = await hire(hash, run.actor, run.params as { id: string } & Record<string, unknown>, client);
      // a confirmed booking photo (1156): the database checked the key, the scope, the preview and the booking's condition report;
      // the bytes, held here only, are checked against the fingerprint, stored privately, then recorded on the report
      if (run?.run === 'photo') r = await photo(hash, msg.params?.arguments as Record<string, unknown>, run.params as Record<string, unknown>, client);
      // a confirmed claim photo or estimate file (1873): the same, for a claim's incident
      if (run?.run === 'claim_file') r = await claimFile(hash, name, msg.params?.arguments as Record<string, unknown>, run.params as Record<string, unknown>, client);
      // REQ-1018 (6520): a confirmed vendor invoice's file, stored here (never on a car or an owner), then sorted to its car and owner
      if (run?.run === 'vendor_invoice') r = await vendorFile(hash, msg.params?.arguments as Record<string, unknown>, run.params as Record<string, unknown>, client);
      // REQ-1230 (7342): a confirmed toll notice or statement file (the finance agent's 407 download): stored, read here, then saved for Finance
      if (run?.run === 'toll_file') r = await tollFile(hash, msg.params?.arguments as Record<string, unknown>, run.params as Record<string, unknown>, client);
      // r50 (5060): a company document's PDF (stored here, then recorded), or a text to sign rendered and sent to its signers
      if (run?.run === 'company_doc') r = await companyDoc(hash, msg.params?.arguments as Record<string, unknown>, run.params as Record<string, unknown>, client);
      if (run?.run === 'company_doc_send' && run.actor) r = await companyDocSend(run.actor, run.params as Record<string, unknown>);
      // Book it now (0770, 0810): a confirmed offer booked at once gets the renter's agreement made here, as the screens do
      // (staff-style requests wait for an Admin: bookNowAgreement does nothing until the booking is approved)
      if (r.ok && BOOK_NOW_TOOLS.includes(name)) {
        const done = r.result as { done?: boolean; result?: unknown } | undefined;
        // REQ-860 (6370), REQ-1011 (6397): a silent call contacts nobody (no agreement email, no Sign and pay link)
        const silent = (msg.params?.arguments as { silent?: unknown } | undefined)?.silent === true;
        if (done?.done && !silent) await bookNowAgreement(done.result);
      }
      // REQ-741 (5730): Airwallex, read here with the server's key after the database checked the key, the scope and the preview
      if (r.ok && typeof run?.run === 'string' && run.run.startsWith('airwallex_')) r = await airwallexTool(r.result as Record<string, unknown>);
      // r50 (3740): a car added through the connector: its title, description and features, and the owner's set-up email if approved
      if (r.ok && (r.result as { run?: string } | undefined)?.run === 'car_added') r = await carAdded(r.result as Record<string, unknown>);
      // r50 (3730): an owner's application approved through the connector: the owner's set-up email, as the application page sends it
      if (r.ok && (r.result as { run?: string } | undefined)?.run === 'owner_setup') r = await ownerSetup(r.result as Record<string, unknown>);
      // r48 (2923): the pay link is cancelled in the database; its payment intent is cancelled at the processor here (never captured)
      if (r.ok && (r.result as { run?: string } | undefined)?.run === 'pay_link_cancel') r = await payLinkCancel(r.result as Record<string, unknown>);
      // REQ-1129 (6761): a card switched on, frozen or closed is changed at Airwallex now, not at the next tick
      if (r.ok && name === 'staff_card_switch' && (r.result as { done?: boolean } | undefined)?.done) await (await import('@/server/staff-cards')).runStaffCards().catch(() => undefined);
      // r50 hotfix2 (5112), REQ-318: a setting, a price or a listing changed through the connector reaches every page, as in Admin
      if (r.ok && PUBLIC_TOOLS.has(name) && (r.result as { done?: boolean } | undefined)?.done) { const { revalidatePath } = await import('next/cache'); revalidatePath('/', 'layout'); }
      // r50 hotfix2 (5245, REQ-149): a renter's new email reaches the sign-in too, as the renter edit screen does
      if (r.ok && name === 'update_renter') r = await renterSignIn(r);
      // REQ-863 (6372): a confirmed change_signin_email: the sign-in service takes the address and the set-password link goes there
      if (r.ok && name === 'change_signin_email') {
        const d = r.result as { done?: boolean; result?: { user_id?: string | null; email?: string | null } } | undefined;
        if (d?.done) { const { applySignInEmail } = await import('@/server/signin-email'); r = { ...r, result: { ...d, signin: await applySignInEmail(d.result) } }; }
      }
      // a bug report's pictures (2340): private files, given as links that expire in ten minutes
      if (r.ok && name === 'bug_report_get') r = { ...r, result: await signedShots(r.result) };
      // r50 (3870): files (a recording, ID images, a signed agreement, photos) as links signed for ten minutes
      if (r.ok) r = { ...r, result: await signConnectorFiles(r.result) };
      const out = r.ok ? withLinks(r.result) : { error: r.error };
      return json(reply(msg.id, { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], structuredContent: Array.isArray(out) ? { items: out } : out, isError: !r.ok }));
    }
    default:
      if (isNote) return new Response(null, { status: 202 });
      return json(fail(msg.id, -32601, `Method not found: ${msg.method}`));
  }
}

async function photo(hash: string, args: Record<string, unknown> | undefined, p: Record<string, unknown>, client: string): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const b64 = typeof args?.image_base64 === 'string' ? args.image_base64 : '';
  if (!b64 || (await sha256Hex(b64)) !== p.image_sha256) return { ok: false, status: 400, error: 'The photo differs from the preview: preview again' };
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(b64.replace(/^data:image\/[a-z]+;base64,/, '')), (c) => c.charCodeAt(0)); } catch { return { ok: false, status: 400, error: 'image_base64 is not base64' }; }
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (!jpg && !png) return { ok: false, status: 400, error: 'That file is not a photo (JPEG or PNG)' };
  if (bytes.length > MAX_PHOTO_BYTES) return { ok: false, status: 400, error: 'Each photo must be under 8 MB' };
  const path = `bookings/${String(p.booking_id)}/claude/${crypto.randomUUID()}.${png ? 'png' : 'jpg'}`;
  try {
    await (await storage()).put('condition-photos', path, bytes, png ? 'image/png' : 'image/jpeg');
    const out = await rpc('server_api_photo_record' as never, { p_hash: hash, p_preview: String(args?.preview_id ?? ''), p_path: path, p_width: 0, p_height: 0, p_client: client } as never, SR);
    return { ok: true, result: out };
  } catch (e) { return { ok: false, status: 400, error: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The photo was not stored' }; }
}

async function claimFile(hash: string, tool: string, args: Record<string, unknown> | undefined, p: Record<string, unknown>, client: string): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const b64 = typeof args?.file_base64 === 'string' ? args.file_base64 : '';
  if (!b64 || (await sha256Hex(b64)) !== p.file_sha256) return { ok: false, status: 400, error: 'The file differs from the preview: preview again' };
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(b64.replace(/^data:[a-z]+\/[a-z]+;base64,/, '')), (c) => c.charCodeAt(0)); } catch { return { ok: false, status: 400, error: 'file_base64 is not base64' }; }
  const kind = claimFileKind(bytes);
  if (!kind || (tool === 'attach_claim_photo' && kind.ext === 'pdf')) return { ok: false, status: 400, error: tool === 'attach_claim_photo' ? 'That file is not a photo (JPEG or PNG)' : 'That file is not a PDF, JPEG or PNG' };
  if (bytes.length > MAX_CLAIM_FILE_BYTES) return { ok: false, status: 400, error: 'Each file must be under 8 MB' };
  const path = `claims/${String(p.claim_id)}/claude/${crypto.randomUUID()}.${kind.ext}`;
  try {
    await (await storage()).put('documents', path, bytes, kind.mime);
    const out = await rpc('server_api_claim_file_record' as never, { p_hash: hash, p_preview: String(args?.preview_id ?? ''), p_path: path, p_mime: kind.mime, p_sha: await sha256Hex(b64), p_client: client } as never, SR);
    return { ok: true, result: out };
  } catch (e) { return { ok: false, status: 400, error: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The file was not stored' }; }
}

async function vendorFile(hash: string, args: Record<string, unknown> | undefined, p: Record<string, unknown>, client: string): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const b64 = typeof args?.file_base64 === 'string' ? args.file_base64 : '';
  if (!b64 || (await sha256Hex(b64)) !== p.file_sha256) return { ok: false, status: 400, error: 'The file differs from the preview: preview again' };
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(b64.replace(/^data:[a-z]+\/[a-z]+;base64,/, '')), (c) => c.charCodeAt(0)); } catch { return { ok: false, status: 400, error: 'file_base64 is not base64' }; }
  const kind = claimFileKind(bytes);
  if (!kind) return { ok: false, status: 400, error: 'That file is not a PDF, JPEG or PNG' };
  if (bytes.length > MAX_VENDOR_FILE_BYTES) return { ok: false, status: 400, error: 'The file must be under 8 MB' };
  const path = `vendor-invoices/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${kind.ext}`;
  const st = await storage();
  try {
    await st.put('documents', path, bytes, kind.mime);
    const out = await rpc('server_api_vendor_invoice_record' as never, { p_hash: hash, p_preview: String(args?.preview_id ?? ''), p_path: path, p_mime: kind.mime, p_sha: await bytesSha(bytes), p_client: client } as never, SR);
    return { ok: true, result: out };
  } catch (e) {
    await st.remove('documents', path).catch(() => undefined);
    return { ok: false, status: 400, error: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The file was not stored' };
  }
}

/** REQ-1230: a notice or statement file from read_toll_notice. Stored privately, read as the Read a notice screen reads it (a
 *  CSV with the issuer's saved columns, a PDF from its text), then saved with the database (server_api_toll_file_record), which
 *  attaches the file to every notice already logged without one and leaves the new lines for the automatic confirm. A scan or a
 *  photo is stored and saved with no lines: a person reads it on the screen. */
async function tollFile(hash: string, args: Record<string, unknown> | undefined, p: Record<string, unknown>, client: string): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const b64 = typeof args?.file_base64 === 'string' ? args.file_base64 : '';
  if (!b64 || (await sha256Hex(b64)) !== p.file_sha256) return { ok: false, status: 400, error: 'The file differs from the preview: preview again' };
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(b64.replace(/^data:[a-z]+\/[a-z.+-]+;base64,/, '')), (c) => c.charCodeAt(0)); } catch { return { ok: false, status: 400, error: 'file_base64 is not base64' }; }
  const name = String(args?.file_name ?? 'statement');
  const kind = noticeFileKind(bytes, name);
  if (!kind) return { ok: false, status: 400, error: 'That file is not a PDF, JPEG, PNG or CSV (a CSV needs a .csv file_name)' };
  if (bytes.length > NOTICE_MAX_BYTES) return { ok: false, status: 400, error: 'The file must be under 15 MB' };
  const ctx = await rpc('server_api_toll_file_context' as never, { p_hash: hash, p_preview: String(args?.preview_id ?? '') } as never, SR) as unknown as { profiles: Profile[]; plates: string[]; transponders: string[]; settings: { max_pages: number } };
  let save: TollSave | null = null;
  try {
    if (kind.kind === 'csv') save = csvSave(csvSetup(new TextDecoder().decode(bytes), ctx.profiles), ctx.plates);
    else if (kind.kind === 'pdf') {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, disableFontFace: true, useWorkerFetch: false, verbosity: 0 }).promise;
      const t = await pdfLines(doc, ctx.settings.max_pages || 40);
      if (t.chars >= 80) {
        const profiles = ctx.profiles.filter((x) => x.source === 'pdf_text');
        const profile = pickProfile(t.lines.map((l) => l.text).join('\n'), profiles);
        const r = readText(t.lines, profile, { plates: ctx.plates, transponders: ctx.transponders });
        if (r.lines.length) save = textSave(r, profile, t.pages);
      }
    }
  } catch (e) { save = { method: 'manual', kind: 'toll_invoice', problems: [`Not read by itself: ${e instanceof Error ? e.message : 'unreadable'}`], lines: [] }; }
  save ??= { method: 'manual', kind: 'toll_invoice', problems: ['Not read by itself (a scan, a photo, or no lines found): read it on the Read a notice screen'], lines: [] };
  const path = `tolls/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${kind.ext}`;
  const st = await storage();
  try {
    await st.put('documents', path, bytes, kind.mime);
    const out = await rpc('server_api_toll_file_record' as never, { p_hash: hash, p_preview: String(args?.preview_id ?? ''), p_path: path, p_mime: kind.mime, p_sha: await bytesSha(bytes),
      p_title: name.slice(0, 200), p_save: { ...save, file_name: name.slice(0, 200), mime_type: kind.mime }, p_client: client } as never, SR);
    return { ok: true, result: out };
  } catch (e) {
    await st.remove('documents', path).catch(() => undefined);
    return { ok: false, status: 400, error: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The file was not stored' };
  }
}

async function companyDoc(hash: string, args: Record<string, unknown> | undefined, p: Record<string, unknown>, client: string): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const b64 = typeof args?.pdf_base64 === 'string' ? args.pdf_base64 : '';
  if (!b64 || (await sha256Hex(b64)) !== p.pdf_sha256) return { ok: false, status: 400, error: 'The PDF differs from the preview: preview again' };
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(b64.replace(/^data:[a-z]+\/[a-z]+;base64,/, '')), (c) => c.charCodeAt(0)); } catch { return { ok: false, status: 400, error: 'pdf_base64 is not base64' }; }
  if (!isPdf(bytes)) return { ok: false, status: 400, error: 'That file is not a PDF' };
  if (bytes.length > COMPANY_DOC_CONNECTOR_MAX_BYTES) return { ok: false, status: 400, error: 'The PDF must be under 15 MB' };
  const folder = typeof p.document_id === 'string' && /^[0-9a-f-]{36}$/.test(p.document_id) ? p.document_id : crypto.randomUUID();
  const path = `company-documents/${folder}/${crypto.randomUUID()}.pdf`;
  const st = await storage();
  try {
    await st.put('documents', path, bytes, 'application/pdf');
    const out = await rpc('server_api_company_document_record' as never, { p_hash: hash, p_preview: String(args?.preview_id ?? ''), p_path: path, p_size: bytes.length, p_sha: await bytesSha(bytes), p_client: client } as never, SR);
    return { ok: true, result: out };
  } catch (e) {
    await st.remove('documents', path).catch(() => undefined);
    return { ok: false, status: 400, error: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The PDF was not stored' };
  }
}

/** A text to sign with every fill-in: rendered and sent to its signers, as the Admin whose key it is (the database checks it). */
async function companyDocSend(actor: string, p: Record<string, unknown>): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const version = typeof p.version_id === 'string' ? p.version_id : '';
  try {
    const sent = await sendForSigning(actor, 'aal2', version);
    return { ok: true, result: { done: true, ...p, ...sent, admin_path: `/admin/company-documents/${String(p.document)}` } };
  } catch (e) {
    // saved, not sent: the page has Send for signing
    return { ok: true, result: { done: true, ...p, sent: false, send_error: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not sent', admin_path: `/admin/company-documents/${String(p.document)}` } };
  }
}

async function hire(hash: string, actor: string, p: { id: string } & Record<string, unknown>, client: string): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  let out: Awaited<ReturnType<typeof oneStepHire>>;
  try {
    out = await oneStepHire(actor, 'aal2', { id: p.id, function: (p.function as string) ?? null, start_on: (p.start_on as string) ?? null,
      pay_cents: typeof p.pay_cents === 'number' ? p.pay_cents : null, pay_currency: (p.pay_currency as string) ?? null });
  } catch (e) { out = { ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The hire failed' }; }
  await rpc('server_api_hire_result', { p_hash: hash, p_application: p.id, p_ok: out.ok, p_error: out.ok ? '' : out.message, p_client: client }, SR).catch(() => null);
  return out.ok ? { ok: true, result: { done: true, tool: 'hire_applicant', onboarding: out.status, admin_path: `/admin/hiring/${p.id}` } } : { ok: false, status: 400, error: out.message };
}

/** A bug report with a link for each picture (ten minutes); the storage paths are not shown. */
async function signedShots(v: unknown): Promise<unknown> {
  const o = v as { screenshots?: Array<{ path: string; mime: string; bytes: number; kind: string }> } | undefined;
  if (!o?.screenshots?.length) return v;
  const st = await storage();
  const shots = await Promise.all(o.screenshots.map(async (x, i) => ({ n: i + 1, kind: x.kind, mime: x.mime, bytes: x.bytes,
    url: x.path.startsWith('bug-reports/') ? await st.signedDownloadUrl('documents', x.path, 600, `bug-picture-${i + 1}.${x.path.split('.').pop()}`).catch(() => null) : null,
    expires_in_seconds: 600 })));
  return { ...o, screenshots: shots.map((x) => ({ ...x, url: x.url && x.url.startsWith('/') ? siteUrl() + x.url : x.url })) };
}

/** The portal links in full (the database gives paths). */
function withLinks(v: unknown): unknown {
  const site = siteUrl();
  const fix = (o: unknown): unknown => {
    if (Array.isArray(o)) return o.map(fix);
    if (o && typeof o === 'object') {
      const r: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(o)) {
        if (k === 'admin_path' && typeof x === 'string') r.admin_url = site + x; else r[k] = fix(x);
      }
      return r;
    }
    return o;
  };
  return fix(v);
}

/** r48 (2923): cancel_pay_link, confirmed: the link is already cancelled in the database; the payment intent is cancelled at
 *  the processor (an intent already canceled is fine). Nothing is captured or refunded. */
async function payLinkCancel(res: Record<string, unknown>): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const { run: _run, ...rest } = res;
  void _run;
  const pi = String(res.payment_intent ?? '');
  // REQ-1140: a link never opened has no payment intent yet: the database cancel is the whole job
  if (!pi) return { ok: true, result: { ...rest, processor: 'no payment intent: the link is cancelled, so it cannot be paid' } };
  let processor: string;
  try {
    const p = await payments();
    const i = await p.retrieveIntent(pi);
    processor = i.status === 'canceled' ? 'already canceled' : i.status === 'succeeded' ? 'succeeded at the processor: not cancelled, check airwallex_booking' : (await p.cancelIntent(pi, `void:${pi}`)).status;
  } catch (e) { processor = `not cancelled at the processor (${e instanceof Error ? e.message.slice(0, 120) : 'error'}): the link is cancelled, so it cannot be paid`; }
  return { ok: true, result: { ...rest, processor } };
}

/** r50 (3740): the VIN decoded with the site's decoder (vPIC) and recorded in vin_decodes, as Add a car does in the browser;
 *  a VIN already decoded, or that failed in the last hour, or with a wrong check digit, is not asked again. Never throws. */
async function decodeForConnector(raw: unknown): Promise<void> {
  const vin = typeof raw === 'string' ? raw.toUpperCase().replace(/[\s-]/g, '') : '';
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return;
  try {
    const f = (await rpc('server_vin_facts', { p_vin: vin }, SR)) as unknown as { decode: unknown; decode_failed_at?: string | null; check_ok?: boolean };
    const recent = f.decode_failed_at && Date.now() - new Date(f.decode_failed_at).getTime() < 3_600_000;
    if (f.decode || recent || f.check_ok === false) return;
    const { decodeVin } = await import('@/integrations/vin');
    const d = await decodeVin(vin).catch(() => null);
    if (d) await rpc('server_record_vin_decode', { p_vin: vin, p_provider: d.provider, p_output: d.result as never }, SR).catch(() => undefined);
  } catch { /* the database says what it could not read */ }
}
async function carAdded(res: Record<string, unknown>): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const { run: _r, actor, approve, ...rest } = res;
  void _r;
  const { afterCarAdded } = await import('@/server/car-added');
  afterCarAdded();
  const setup = (approve as { setup?: { needed: boolean; owner_id: string; has_account: boolean; email: string | null; name: string } | null } | null)?.setup;
  if (!res.approved || !setup?.needed) return { ok: true, result: rest };
  const note = await setupEmail(String(actor), 'aal2', String(res.application_id), setup).catch((e: unknown) => `The set-up email did not go (${e instanceof Error ? e.message.slice(0, 120) : 'error'}): send it from the application page.`);
  return { ok: true, result: { ...rest, setup_email: note } };
}

/** r50 (3730): after approve_owner_car, the set-up email the application page would send (never twice: the database says). */
async function ownerSetup(res: Record<string, unknown>): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const { run: _r, actor, ...rest } = res;
  void _r;
  const setup = res.setup as { needed?: boolean; owner_id: string; has_account: boolean; email: string | null; name: string } | null | undefined;
  if (!setup?.needed) return { ok: true, result: rest };
  const note = await setupEmail(String(actor), 'aal2', String(res.application_id), setup).catch((e: unknown) => `Approved. The set-up email did not go (${e instanceof Error ? e.message.slice(0, 120) : 'error'}): send it from the application page.`);
  return { ok: true, result: { ...rest, setup_email: note } };
}

/** REQ-741 (5730): the Airwallex tools. Reads only GET (airwallex-inspect.ts); airwallex_record_paid records a payment
 *  Airwallex shows succeeded through the webhook's own steps (intent-events.ts), or, taken outside the site, as Link a card
 *  payment does; airwallex_payment_link makes a link and sends nothing; airwallex_import_payouts writes reconciliation rows. */
async function airwallexTool(res: Record<string, unknown>): Promise<{ ok: boolean; status?: number; result?: unknown; error?: string }> {
  const a = await airwallexOnly();
  if (!a) return { ok: false, status: 400, error: 'Airwallex is not the card processor on this server (PAYMENTS_PROVIDER is not airwallex, or AIRWALLEX_CLIENT_ID and AIRWALLEX_API_KEY are not set)' };
  const { run, ...rest } = res;
  const p = (res.params ?? {}) as Record<string, unknown>;
  try {
    if (run === 'airwallex_account') {
      const ok = await a.api.login().then(() => ({ ok: true, error: null as string | null })).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'error' }));
      const now = new Date();
      const day = ok.ok ? (await a.api.intents({ from_created_at: new Date(now.getTime() - 86_400_000).toISOString(), to_created_at: now.toISOString(), page_size: 100 }).catch(() => ({ items: [] }))).items : [];
      const disputes = ok.ok ? await a.api.disputes({ status: 'REQUIRES_RESPONSE', size: 100 }).then((l) => l.items.length).catch(() => null) : null;
      const settled = ok.ok ? (await a.api.settlements({ from_settled_at: new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10), to_settled_at: now.toISOString().slice(0, 10), status: 'SETTLED', page_size: 10 }).catch(() => ({ items: [] }))).items : [];
      const wallet = { balances: null as Awaited<ReturnType<typeof a.api.balances>> | null, error: null as string | null };
      if (ok.ok) await a.api.balances().then((b) => { wallet.balances = b; }).catch((e: unknown) => { wallet.error = e instanceof Error ? e.message.slice(0, 200) : 'error'; });
      const issuing = ok.ok ? await issuingApi()?.probe().then(() => ({ enabled: true, error: null as string | null })).catch((e: unknown) => ({ enabled: false, error: e instanceof Error ? e.message.slice(0, 200) : 'error' })) ?? null : null;
      return { ok: true, result: airwallexAccountView(ok.ok, ok.error, a.env, !!env().AIRWALLEX_WEBHOOK_SECRET, day, disputes, settled, wallet, issuing) };
    }
    if (run === 'airwallex_find') {
      const known = async (ids: string[]) => (await rpc('server_airwallex_known' as never, { p_ids: ids } as never, SR)) as unknown as AirwallexKnown;
      const found = await findAirwallexPayments((q) => a.api.intents(q), { from: new Date(String(res.from)), to: new Date(String(res.to)), amount_cents: typeof res.amount_cents === 'number' ? res.amount_cents : null }, known,
        async (q) => (await rpc('server_airwallex_suggest' as never, { p: q } as never, SR)) as unknown as Array<{ booking_number: string; why: string }>,
        async (id, link) => ({ intent: await a.api.intent(id).catch(() => null), link: link ? await a.api.paymentLink(link).catch(() => null) : null }));
      return { ok: true, result: { from: res.from, to: res.to, amount_cents: res.amount_cents ?? null, ...found } };
    }
    if (run === 'airwallex_link_preview' || run === 'airwallex_payouts_preview' || run === 'airwallex_dispute_preview') return { ok: true, result: { ...rest, can_confirm: true } };
    if (run === 'airwallex_dispute') {
      // REQ-811 (7313): the database checked the key, the Admin, the preview and the pack; the evidence is uploaded and posted here
      const { submitDisputeToAirwallex } = await import('@/server/airwallex-dispute-submit');
      const out = await submitDisputeToAirwallex(String(res.actor), String(p.booking_number));
      return { ok: true, result: { done: true, ...out, marked_submitted: true } };
    }
    if (run === 'airwallex_link') {
      // the owner Dec 9: the link is the website's own pay page (/pay/<token>), never the raw Airwallex link. It is made as an Admin
      // makes a card request on the booking (payreq_create, the Airwallex payment started behind it), so paying it records itself.
      const amount = Number(p.amount_cents);
      const actor = String(res.actor ?? '');
      const note = String(p.note || '').trim();
      const token = newPayToken();
      const tokenHash = await payTokenHash(token);
      const make = (covers: 'balance' | 'later') => door<PayLinkRow>(actor, 'ops_do', 'payreq_create',
        { booking: p.booking_number, kind: 'charge', covers, amount_cents: amount, channel: 'link', reason: note || 'Payment on your booking', token_sha256: tokenHash }, 'aal2');
      const q = await make('balance').catch(() => make('later'));
      const pay = await payments();
      const customerId = await renterCustomer(pay, q.renter);
      const intent = await pay.createStaffIntent({ amountCents: q.amount_cents, customerId, capture: 'manual', extendedHold: false,
        description: `CarmaCars booking ${q.booking_number}: ${note || q.covers}`,
        metadata: { booking_id: q.booking_id, booking_number: q.booking_number, purpose: 'staff_request', payment_request_id: q.id, covers: q.covers }, idempotencyKey: `payreq:${q.id}` });
      await rpc('server_payreq_attach', { p_id: q.id, p_intent: intent.id }, SR);
      return { ok: true, result: { done: true, booking_number: p.booking_number, link: `${siteUrl()}/pay/${token}`, request_id: q.id, amount_cents: q.amount_cents, expires_in_days: 3, sent: false,
        next: 'Send this website payment link to the renter (it opens the CarmaCars pay page). When it is paid, the payment is recorded on the booking by itself.' } };
    }
    if (run === 'airwallex_payouts') {
      const out: unknown[] = [];
      for (let page = 0; page < 20; page++) {
        const l = await a.api.settlements({ from_settled_at: String(p.from), to_settled_at: String(p.to), status: 'SETTLED', page_num: page, page_size: 100 });
        for (const st of l.items) {
          const records = [];
          let after: string | undefined;
          for (let n = 0; n < 50; n++) {
            const r = await a.api.settlementRecords({ settlement_id: st.id, page_size: 100, ...(after ? { page: after } : {}) });
            records.push(...r.items);
            if (!r.has_more || !r.page_after) break;
            after = r.page_after;
          }
          out.push(await rpc('server_airwallex_payout_record' as never, { p_by: String(res.actor), p: payoutOf(st, records) } as never, SR));
        }
        if (!l.has_more) break;
      }
      return { ok: true, result: { done: true, from: p.from, to: p.to, payouts: out } };
    }
    // airwallex_record_preview, airwallex_record
    const bookingId = String(p.id ?? '');
    const found = await a.lookup(String(p.payment_intent)).catch(() => null);
    if (!found) return run === 'airwallex_record_preview' ? { ok: true, result: { ...rest, can_confirm: false, warning: 'Airwallex has no such payment' } } : { ok: false, status: 400, error: 'Airwallex has no such payment' };
    const i = found.intent;
    const tiedTo = i.metadata.booking_id ?? null;
    // REQ-1057 (6620): cad_amount_cents is the Admin's CAD amount for a payment taken in another currency; as "deposit" records
    // an untied payment as the deposit whatever is open (after the return too, or a part of the deposit)
    const cad = typeof p.cad_amount_cents === 'number' ? p.cad_amount_cents : null;
    const asDeposit = p.as === 'deposit';
    const amount = notCad(i) && cad ? cad : i.amountCents;
    // only a payment Airwallex shows succeeded: recording a hold could capture it, and this tool never moves money
    const refuse = i.status === 'requires_capture' ? 'This is a hold waiting to be captured, not a payment: settle it from the booking (Settle the deposit), never from here'
      : i.status !== 'succeeded' ? `Airwallex shows this payment ${i.status}: nothing is recorded`
      : tiedTo && tiedTo !== bookingId ? `This Airwallex payment belongs to booking ${i.metadata.booking_number ?? tiedTo}, not ${String(p.booking_number)}`
      : notCad(i) && !cad ? `${notCadWhy(i)} An Admin can give cad_amount_cents, the CAD amount to record.`
      : !notCad(i) && cad ? 'cad_amount_cents is only for a payment taken in another currency'
      : (cad || asDeposit) && i.metadata.purpose ? 'This payment was started by the site for this booking: it is recorded as the webhook would, without as or cad_amount_cents'
      : null;
    const paid = notCad(i) ? { paid_currency: String(i.currency).toUpperCase(), paid_amount_cents: i.amountCents } : {};
    const base = { ...rest, airwallex_status: i.status, amount_cents: i.amountCents, ...(notCad(i) ? { currency: String(i.currency).toUpperCase(), record_cad_cents: cad } : {}),
      card: i.card ? `${i.card.brand} ${i.card.last4}` : null, payment_link: found.raw.payment_link_id ?? null };
    const created = typeof found.raw.created_at === 'string' ? new Date(found.raw.created_at) : null;
    const receivedOn = created && !Number.isNaN(created.getTime()) ? created.toLocaleDateString('sv-SE', { timeZone: 'America/Toronto' }) : null;
    const deposit = { booking: String(p.booking_number), amount_cents: amount, reference: i.id, card_last4: i.card?.last4 ?? null, card_brand: i.card?.brand ?? null, received_on: receivedOn,
      note: `Card deposit taken in Airwallex, linked by the connector${notCad(i) ? ` (paid ${(i.amountCents / 100).toFixed(2)} ${String(i.currency).toUpperCase()}, recorded as ${(amount / 100).toFixed(2)} CAD by Admin decision)` : ''}`, ...paid };
    if (run === 'airwallex_record_preview') {
      if (refuse) return { ok: true, result: { ...base, can_confirm: false, warning: refuse } };
      if (i.metadata.purpose) return { ok: true, result: { ...base, can_confirm: true, started_by_site: true } };
      if (asDeposit) return { ok: true, result: { ...base, untied: true, can_confirm: true, will_do: `Record ${(amount / 100).toFixed(2)} CAD on ${String(p.booking_number)} as the deposit, charged to ${base.card ?? 'the card'}${receivedOn ? ` on ${receivedOn}` : ''}. A deposit already taken on the booking is refused. Nothing is charged, captured or refunded.` } };
      const plan = (await rpc('server_stripe_untied_plan' as never, { p_booking: bookingId, p_amount: amount, p_currency: 'cad', p_intent: i.id, p_charge: null } as never, SR)) as unknown as PlanAnswer;
      return { ok: true, result: { ...base, untied: true, plan, can_confirm: plan.ok, ...(plan.ok ? { will_do: untiedWillDo(`Airwallex ${i.id}`, amount, String(p.booking_number), plan) } : { warning: `Untied payment (no booking at Airwallex): ${plan.reason}` }) } };
    }
    if (refuse) return { ok: false, status: 400, error: refuse };
    if (i.metadata.purpose) {
      const type = 'payment_intent.succeeded';
      const out = await settleIntentEvent(`connector:${i.id}`, type, { id: i.id, object: 'payment_intent', metadata: i.metadata });
      return { ok: true, result: { done: true, booking_number: p.booking_number, recorded: i.id, settled: out, charged: false, captured: false } };
    }
    if (asDeposit) {
      const out = (await rpc('server_airwallex_record_deposit' as never, { p_by: String(res.actor), p: deposit } as never, SR)) as unknown as Record<string, unknown>;
      return { ok: true, result: { done: true, booking_number: p.booking_number, recorded: i.id, untied: true, as: 'deposit', deposit_cents: out.amount_cents, charged: false, captured: false, refunded: false } };
    }
    const out = (await rpc('server_stripe_link_untied' as never, { p_by: String(res.actor), p_booking: bookingId,
      p_verified: { ...verifiedOf(i), same_card: p.same_card === true, ...(notCad(i) ? { currency: 'cad', amount_cents: amount, ...paid } : {}) } } as never, SR)) as unknown as Record<string, unknown>;
    return { ok: true, result: { done: true, booking_number: p.booking_number, recorded: i.id, untied: true, as: out.as, rental_cents: out.rental_cents, deposit_cents: out.deposit_cents, charged: false, captured: false, refunded: false } };
  } catch (e) {
    return { ok: false, status: 502, error: `Airwallex: ${e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '').slice(0, 200) : 'unknown error'}` };
  }
}

/** r50 hotfix2 (5245): after a confirmed update_renter that changed the email of a renter who signs in, the sign-in takes it. */
async function renterSignIn(r: { ok: boolean; result?: unknown; error?: string; status?: number }) {
  const d = r.result as { done?: boolean; result?: { email_changed?: boolean; user_id?: string | null; email?: string | null } } | undefined;
  const x = d?.done ? d.result : undefined;
  if (!x?.email_changed || !x.user_id || !x.email) return r;
  const { auth } = await import('@/lib/auth');
  const a = await auth();
  const s = a.adminSetEmail ? await a.adminSetEmail(x.user_id, x.email) : { ok: true as const, none: true };
  return { ...r, result: { ...d, signin: s.ok ? ('none' in s && s.none ? 'none' : 'updated') : `not updated: ${s.message}` } };
}
