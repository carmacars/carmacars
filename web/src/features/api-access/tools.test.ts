import { checkReply } from '../chat/guardrails.ts';
// API access (release 28, B3): the tool list, the scopes and the secrets.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ADMIN_TOOLS, CLAIM_TOOLS, CONNECTOR_URL, OPS_TOOLS, PHOTO_TOOLS, SCOPES, AIRWALLEX_TOOLS, PAY_LINK_TOOLS, LICENCE_TOOLS, TOOLS, WRITABLE, bearer, newSecret, parseScopes, pkceChallenge, secretPrefix, sha256Hex, toolsFor, SUPPLIER_QUOTE_TOOLS, FIELD_JOB_TOOLS, claimFileKind } from './tools.ts';
import { promiseHeld, promiseIn } from './promises.ts';
import { givenWords, plainWords } from './plain-words.mjs';
import { BASELINE_SQL, baselineFn } from '../../lib/db/baseline-sql.ts';

test('every tool names a known scope, and only the update tools write', () => {
  for (const t of TOOLS) assert.ok(t.scope === 'any' || (SCOPES as readonly string[]).includes(t.scope), t.name);
  assert.deepEqual(TOOLS.filter((t) => !t.readOnly && t.scope !== 'admin:write').map((t) => t.name).sort(), ['update_booking', 'update_owner', 'update_request']);
  for (const t of TOOLS.filter((x) => !x.readOnly)) assert.ok(t.scope.endsWith(':write'), t.name);
});

test('the writable fields never include money, status or identity numbers', () => {
  const all = Object.values(WRITABLE).flat() as string[];
  for (const bad of ['status', 'total_due_at_booking_cents', 'deposit_cents', 'balance_carried_forward_cents', 'payout_method', 'corporation_number', 'registrant_identification_number', 'vehicle_id', 'renter_id'])
    assert.ok(!all.includes(bad), bad);
});

test('a key with read scopes sees only the read tools', () => {
  assert.deepEqual(toolsFor(['bookings:read']).map((t) => t.name), ['whoami', 'list_bookings', 'get_booking']);
});

test('scopes asked by Claude: the known ones; none asked: all', () => {
  assert.deepEqual(parseScopes('bookings:read owners:write payments:write'), ['bookings:read', 'owners:write']);
  assert.deepEqual(parseScopes(''), [...SCOPES]);
});

test('secrets: random, prefixed, hashed; PKCE S256 as RFC 7636 computes it', async () => {
  const a = newSecret('cc_live_'), b = newSecret('cc_live_');
  assert.notEqual(a, b);
  assert.match(a, /^cc_live_[A-Za-z0-9_-]{43}$/);
  assert.equal(secretPrefix(a), a.slice(0, 12));
  assert.match(await sha256Hex(a), /^[0-9a-f]{64}$/);
  // the example of RFC 7636, appendix B
  assert.equal(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('the bearer of an Authorization header', () => {
  assert.equal(bearer('Bearer cc_live_abcdefghijklmnopqrstuvwxyz'), 'cc_live_abcdefghijklmnopqrstuvwxyz');
  assert.equal(bearer('Basic abc'), null);
  assert.equal(bearer(null), null);
  assert.equal(bearer('Bearer short'), null);
});

// release 33 (0732): the Admin's actions
const SQL = BASELINE_SQL
  // REQ-1388 (7760): photo_hide, photo_move
  + readFileSync(new URL('../../../../supabase/migrations/7760_req1388_photo_hide_move.sql', import.meta.url), 'utf8')
  // REQ-1466 (7882): mark_keeping_car
  + readFileSync(new URL('../../../../supabase/migrations/7882_req1466_mark_keeping_from_the_connector.sql', import.meta.url), 'utf8')
  // REQ-1498 (7904): set_staff_phone
  + readFileSync(new URL('../../../../supabase/migrations/7904_req1498_admin_changes_a_staff_phone.sql', import.meta.url), 'utf8')
  // REQ-1562 (8015): outreach_add, outreach_record
  + readFileSync(new URL('../../../../supabase/migrations/8015_req1562_growth_outreach.sql', import.meta.url), 'utf8')
  // REQ-1541 (7976): set_car_supply
  + readFileSync(new URL('../../../../supabase/migrations/7976_req1541_who_supplies_a_car_from_the_connector.sql', import.meta.url), 'utf8')
  // REQ-1531 (7954): replace_driver
  + readFileSync(new URL('../../../../supabase/migrations/7954_req1531_replace_an_additional_driver.sql', import.meta.url), 'utf8')
  // REQ-1486 (8026): set_partner_cost
  + readFileSync(new URL('../../../../supabase/migrations/8026_req1486_partner_cost_and_what_a_sum_is_made_of.sql', import.meta.url), 'utf8')
  // REQ-1398 (7757): credit_owner_invoice
  + readFileSync(new URL('../../../../supabase/migrations/7757_req1398_credit_note_reaches_the_payout.sql', import.meta.url), 'utf8');

test('every Admin write is two-step: confirm and preview_id in its input, and the database knows it', () => {
  const inDb = [...SQL.matchAll(/when '([a-z_]+)'\s+then '\{"call"/g)].map((m) => m[1]).sort();
  const writes = ADMIN_TOOLS.filter((t) => !t.readOnly);
  for (const t of writes) assert.ok(inDb.includes(t.name), t.name);
  for (const t of writes) {
    const props = (t.inputSchema as { properties: Record<string, unknown> }).properties;
    assert.ok(props.confirm && props.preview_id, t.name);
    assert.equal(t.scope, 'admin:write', t.name);
    assert.match(t.description, /preview/, t.name);
  }
});

test('the Admin reads are the database\'s, read only, admin:read', () => {
  const m = /api_admin_reads\(\) RETURNS text\[\]\s+LANGUAGE sql IMMUTABLE\s+AS \$\$ select array\[([^\]]+)\]/.exec(SQL);
  assert.ok(m);
  const inDb = m![1]!.split(',').map((x) => x.trim().replace(/'/g, '')).sort();
  assert.deepEqual(ADMIN_TOOLS.filter((t) => t.readOnly).map((t) => t.name).sort(), inDb);
  for (const t of ADMIN_TOOLS.filter((x) => x.readOnly)) assert.equal(t.scope, 'admin:read');
});

test('a key with the Admin scopes sees the Admin tools; names are unique', () => {
  const names = TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(toolsFor(['admin:write']).some((t) => t.name === 'hire_applicant'));
  assert.ok(!toolsFor(['admin:read']).some((t) => t.name === 'cancel_booking'));
  assert.equal(CONNECTOR_URL, 'https://carmacars.ca/api/mcp');
});

// release 34 (0810): Book it now from the connector
test('Book it now: send_offer and create_offer take book_now, book_offer_now books an offer that is out, each two-step', () => {
  for (const n of ['send_offer', 'create_offer']) {
    const t = ADMIN_TOOLS.find((x) => x.name === n)!;
    const props = (t.inputSchema as { properties: Record<string, { type?: string }> }).properties;
    assert.equal(props.book_now?.type, 'boolean', n);
    assert.ok(props.book_now_reason, n);
  }
  const t = ADMIN_TOOLS.find((x) => x.name === 'book_offer_now')!;
  assert.equal(t.scope, 'admin:write');
  assert.deepEqual((t.inputSchema as { required: string[] }).required, ['booking']);
  assert.match(t.description, /Two steps/);
  assert.match(t.description, /without the renter's approval/);
});

// release 35 (1156): the Admin's daily operations
const SQL1156 = BASELINE_SQL;
test('1156: the operations tools are the database\'s: lists page and hide test records, writes are two-step, money out is prepared only', () => {
  const arr = (fn: string) => /select array\[([^\]]+)\]/.exec(SQL1156.slice(SQL1156.indexOf(`CREATE FUNCTION app.${fn}()`)))![1]!.split(',').map((x) => x.trim().replace(/'/g, ''));
  const lists = arr('api_list_tools');
  const reads = [...lists.filter((n) => !['list_bookings', 'list_requests', 'list_owners', 'list_cars', 'list_applicants', 'list_staff'].includes(n)), ...arr('api_one_reads')].sort();
  assert.deepEqual(OPS_TOOLS.filter((t) => t.readOnly).map((t) => t.name).sort(), reads);
  const inDb = new Set([...SQL.matchAll(/when '([a-z_]+)'\s+then '\{"call"/g)].map((m) => m[1]!));
  for (const t of OPS_TOOLS.filter((x) => !x.readOnly)) assert.ok(inDb.has(t.name) || ['prepare_money_action', 'upload_booking_photo'].includes(t.name), t.name);
  // and the other way round: every action the database knows is a tool
  for (const n of inDb) assert.ok(TOOLS.some((t) => t.name === n && !t.readOnly), n);
  for (const n of lists) {
    const t = TOOLS.find((x) => x.name === n)!;
    const props = (t.inputSchema as { properties: Record<string, { maximum?: number }> }).properties;
    assert.ok(props.cursor && props.include_test && props.limit?.maximum === 200, n);
  }
  for (const t of OPS_TOOLS.filter((x) => !x.readOnly)) {
    const props = (t.inputSchema as { properties: Record<string, unknown> }).properties;
    assert.ok(props.confirm && props.preview_id && t.scope === 'admin:write', t.name);
  }
  assert.match(OPS_TOOLS.find((t) => t.name === 'prepare_money_action')!.description, /no money moves/);
  assert.ok(!OPS_TOOLS.some((t) => /^(refund|release|payout|charge)/.test(t.name)), 'no tool moves money');
});

// the gaps (1873): files on a claim
const SQL1873 = BASELINE_SQL;
test('1873: the claim file tools are the database\'s, admin:write, two-step, and need the claim', () => {
  assert.deepEqual(CLAIM_TOOLS.map((t) => t.name).sort(), ['attach_claim_estimate', 'attach_claim_photo']);
  for (const t of CLAIM_TOOLS) {
    assert.ok(SQL1873.includes(`'${t.name}'`), t.name);
    assert.equal(t.scope, 'admin:write');
    assert.equal(t.readOnly, false);
    const schema = t.inputSchema as { properties: Record<string, unknown>; required: string[] };
    assert.ok(schema.properties.confirm && schema.properties.preview_id, t.name);
    assert.ok(schema.required.includes('claim'), t.name);
    assert.match(t.description, /Two steps/);
    assert.ok(TOOLS.includes(t));
  }
  assert.deepEqual((CLAIM_TOOLS[0]!.inputSchema as { required: string[] }).required, ['claim', 'file_base64']);
  assert.deepEqual((CLAIM_TOOLS[1]!.inputSchema as { required: string[] }).required, ['claim', 'amount_cents', 'shop_name', 'approved_shop']);
  assert.ok(!toolsFor(['admin:read']).some((t) => t.name.startsWith('attach_claim')), 'a read-only key does not see them');
  assert.ok(toolsFor(['admin:write']).some((t) => t.name === 'attach_claim_photo'));
});

test('1873: the database checks the role, the claim state and the preview before any file is stored', () => {
  assert.match(SQL1873, /app\.is_admin\(\) or app\.va_has\('finance', 'fleet'\)/);
  assert.match(SQL1873, /c\.status in \('closed', 'withdrawn'\)|c\.status in \('closed', 'withdrawn'\) then raise/);
  assert.match(SQL1873, /Preview first: call without confirm/);
  assert.match(SQL1873, /The arguments differ from the preview/);
  assert.match(SQL1873, /Already stored/);
});

test('1873: a claim file is a JPEG, a PNG or a PDF by its bytes, not by its name', () => {
  assert.deepEqual(claimFileKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), { ext: 'jpg', mime: 'image/jpeg' });
  assert.deepEqual(claimFileKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])), { ext: 'png', mime: 'image/png' });
  assert.deepEqual(claimFileKind(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])), { ext: 'pdf', mime: 'application/pdf' });
  assert.equal(claimFileKind(new Uint8Array([0x4d, 0x5a, 0x90, 0x00])), null);
});

// release 47 (2896): the photo standard, read only
const SQL2896 = BASELINE_SQL;
test('2896: photo_standard is a read-only admin:read tool the database answers, logged, never a write', () => {
  const t = PHOTO_TOOLS.find((x) => x.name === 'photo_standard')!;
  assert.ok(t && t.readOnly && t.scope === 'admin:read');
  assert.deepEqual(Object.keys((t.inputSchema as { properties: Record<string, unknown> }).properties).sort(), ['limit', 'offset', 'vehicle']);
  assert.ok(TOOLS.includes(t));
  assert.ok(toolsFor(['admin:read']).some((x) => x.name === 'photo_standard'));
  assert.ok(!toolsFor(['bookings:read']).some((x) => x.name === 'photo_standard'));
  assert.match(SQL2896, /if p_tool not in \('photo_standard', 'stripe_booking', 'stripe_account', 'stripe_record_paid'\) then return app\.api_call_pre2896/);
  assert.match(SQL2896, /api_key_check\(p_hash, case when v_write then 'admin:write' else 'admin:read' end, p_tool/);
  assert.match(SQL2896, /insert into api_calls/);
});
test('REQ-689: no stripe_* or helcim_* tool is listed (Stripe closed, Helcim rejected)', () => {
  assert.ok(!TOOLS.some((t) => /^(stripe|helcim)_/.test(t.name)));
});

test('r48 (2970): record_handover takes deposit_pending with its reason, previewed then confirmed like every write', () => {
  const t = [...TOOLS, ...ADMIN_TOOLS].find((x) => x.name === 'record_handover');
  assert.ok(t, 'record_handover is listed');
  const props = (t!.inputSchema as { properties: Record<string, { type?: string }> }).properties;
  assert.equal(props.deposit_pending?.type, 'boolean');
  assert.equal(props.deposit_pending_reason?.type, 'string');
  assert.equal(props.odometer_confirmed?.type, 'boolean', 'REQ-1300: a checked high odometer can be recorded');
  assert.ok(props.preview_id || props.confirm, 'a write: preview first, then confirm');
  assert.match(t!.description, /deposit_pending true and deposit_pending_reason/);
});

const SQL6770 = BASELINE_SQL;
const SQL2923 = BASELINE_SQL;
test('2923: cancel_pay_link: two-step on admin:write, an Admin only, a paid link refused', () => {
  const t = PAY_LINK_TOOLS.find((x) => x.name === 'cancel_pay_link')!;
  assert.ok(t && !t.readOnly && t.scope === 'admin:write' && t.destructive);
  assert.ok(TOOLS.includes(t));
  const props = (t.inputSchema as { properties: Record<string, unknown>; required: string[] }).properties;
  assert.ok(props.payment_intent && props.confirm && props.preview_id);
  // REQ-1140 (6770): an Airwallex id (int_) or the booking, so a link can be cancelled after the switch from Stripe
  assert.ok(props.booking && props.amount_cents);
  assert.match(SQL6770, /'\^\(int\|pi\)_/);
  assert.match(SQL2923, /if p_tool <> 'cancel_pay_link' then return app\.api_call_pre2923/);
  assert.match(SQL2923, /user_is_admin\(k\.user_id\)/);
  assert.match(SQL2923, /q\.status = 'paid' then\s+raise exception/);
  assert.match(SQL2923, /pv\.args is distinct from v_args/);
});

const SQL3013 = BASELINE_SQL;
test('3013: licence_let_go: two-step on admin:write, an Admin only, with the reason, the Let it go of the booking page', () => {
  const t = LICENCE_TOOLS.find((x) => x.name === 'licence_let_go')!;
  assert.ok(t && !t.readOnly && t.scope === 'admin:write');
  assert.ok(TOOLS.includes(t));
  const s = t.inputSchema as { properties: Record<string, unknown>; required: string[] };
  assert.deepEqual(s.required, ['booking', 'reason']);
  assert.ok(s.properties.confirm && s.properties.preview_id);
  assert.match(SQL3013, /if p_tool <> 'licence_let_go' then return app\.api_call_pre3013/);
  assert.match(SQL3013, /app\.primary_swap_decide\(k\.user_id, jsonb_build_object\('booking', b\.id, 'action', 'override'/);
  assert.match(SQL3013, /pv\.args is distinct from v_args/);
  // REQ-1282 (7401): review_document is an Admin's two-step write (the database refuses an agent's key: 99_licence_reader.sql)
  const r = TOOLS.find((x) => x.name === 'review_document')!;
  assert.ok(r && !r.readOnly && r.scope === 'admin:write');
  assert.deepEqual((r.inputSchema as { required: string[] }).required, ['upload', 'approve']);
});

test('price_tax: the description names plus / included, and the old before_tax / after_tax still work', async () => {
  const { normalizeToolArgs } = await import('./tools.ts');
  const t = ADMIN_TOOLS.find((x) => x.name === 'create_offer')!;
  const d = JSON.stringify(t.inputSchema);
  assert.ok(d.includes('plus') && d.includes('included') && !d.includes('before_tax or after_tax'));
  assert.deepEqual(normalizeToolArgs({ price_tax: 'before_tax', a: 1 }), { price_tax: 'plus', a: 1 });
  assert.deepEqual(normalizeToolArgs({ price_tax: 'after_tax' }), { price_tax: 'included' });
  assert.deepEqual(normalizeToolArgs({ price_tax: 'included' }), { price_tax: 'included' });
  assert.equal(normalizeToolArgs(undefined), undefined);
});

test('REQ-1289: an agreed price or car given at the top level of send_offer goes into changes; other tools are left alone', async () => {
  const { normalizeToolArgs } = await import('./tools.ts');
  assert.deepEqual(normalizeToolArgs({ booking: 'CC-1', rental_charge_cents: 30000, vehicle_id: 'v' }, 'send_offer'), { booking: 'CC-1', changes: { rental_charge_cents: 30000, vehicle_id: 'v' } });
  assert.deepEqual(normalizeToolArgs({ booking: 'CC-1', vehicle_id: 'v', deposit_cents: 1, changes: { km_allowance_per_day: 400 } }, 'revise_offer'), { booking: 'CC-1', vehicle_id: 'v', changes: { km_allowance_per_day: 400, deposit_cents: 1 } });
  assert.deepEqual(normalizeToolArgs({ booking: 'CC-1', deposit_cents: 1 }, 'change_booking'), { booking: 'CC-1', deposit_cents: 1 });
  assert.ok(ADMIN_TOOLS.some((t) => t.name === 'decline_request'));
});

// r49 (3610): Check e-Transfer from the connector
const SQL3610 = BASELINE_SQL;
test('3610: etransfer_check: two-step on admin:write, received or not_received, the database decides as the booking page does', async () => {
  const { ETRANSFER_TOOLS } = await import('./tools.ts');
  const t = ETRANSFER_TOOLS.find((x) => x.name === 'etransfer_check')!;
  assert.ok(t && !t.readOnly && t.scope === 'admin:write');
  assert.ok(TOOLS.includes(t));
  const s = t.inputSchema as { properties: Record<string, { enum?: string[] }>; required: string[] };
  assert.deepEqual(s.required, ['decision']);
  assert.deepEqual(s.properties.decision?.enum, ['received', 'not_received']);
  assert.ok(s.properties.confirm && s.properties.preview_id && s.properties.report && s.properties.booking);
  assert.match(t.description, /Two steps/);
  assert.ok(!toolsFor(['admin:read']).some((x) => x.name === 'etransfer_check'), 'a read-only key does not see it');
  assert.match(SQL3610, /if p_tool <> 'etransfer_check' then return app\.api_call_pre3610/);
  assert.match(SQL3610, /pv\.args is distinct from v_args/);
  assert.match(SQL3610, /v_result := app\.etransfer_decide\(k\.user_id/);
});

// r50 (3800, 3810): sign first from the connector
const SQL3800 = BASELINE_SQL;
const SQL3810 = BASELINE_SQL;
test('r50: owner_agreements reads (admin:read); send_owner_agreement_reminder and set_onboarding_method are two-step (admin:write); the database runs them', async () => {
  const { OWNER_SIGN_TOOLS } = await import('./tools.ts');
  const byName = Object.fromEntries(OWNER_SIGN_TOOLS.map((t) => [t.name, t]));
  assert.ok(byName.owner_next_step?.readOnly && byName.owner_next_step.scope === 'admin:read'); // REQ-1374
  assert.ok(byName.owner_agreements?.readOnly && byName.owner_agreements.scope === 'admin:read');
  assert.ok(byName.owner_documents_check?.readOnly && byName.owner_documents_check.scope === 'admin:read');
  for (const n of ['send_owner_agreement_reminder', 'set_onboarding_method']) {
    const t = byName[n]!;
    assert.ok(!t.readOnly && t.scope === 'admin:write', n);
    const props = (t.inputSchema as { properties: Record<string, unknown> }).properties;
    assert.ok(props.confirm && props.preview_id, n);
    assert.ok(TOOLS.includes(t), n);
  }
  assert.ok(!toolsFor(['admin:read']).some((x) => x.name === 'send_owner_agreement_reminder'), 'a read-only key cannot remind');
  assert.match(SQL3800, /if p_tool not in \('owner_agreements', 'send_owner_agreement_reminder'\) then return app\.api_call_pre3800/);
  assert.match(SQL3810, /if p_tool <> 'set_onboarding_method' then return app\.api_call_pre3810/);
  assert.match(SQL3800 + SQL3810, /pv\.args is distinct from v_args/);
});
test('r50: the owner car tools are two-step writes', async () => {
  const { OWNER_CAR_TOOLS } = await import('./tools.ts');
  const by = (n: string) => OWNER_CAR_TOOLS.find((x) => x.name === n)!;
  for (const n of ['approve_owner_car', 'fleet_lease_car_set', 'add_car']) { assert.equal(by(n).readOnly, false, n); assert.equal(by(n).scope, 'admin:write', n); }
  for (const n of ['approve_owner_car', 'fleet_lease_car_set']) assert.ok(TOOLS.some((t) => t.name === n), n);
  assert.deepEqual(by('fleet_lease_car_set').inputSchema.required, ['vehicle', 'tier']);
});

// r50 (4500): the townhall from the connector
const SQL4500 = BASELINE_SQL;
test('r50: townhall_status reads (admin:read); townhall_set_call_url and townhall_rebuild_deck are two-step (admin:write); the database runs them', async () => {
  const { TOWNHALL_TOOLS } = await import('./tools.ts');
  const byName = Object.fromEntries(TOWNHALL_TOOLS.map((t) => [t.name, t]));
  assert.ok(byName.townhall_status?.readOnly && byName.townhall_status.scope === 'admin:read');
  for (const n of ['townhall_set_call_url', 'townhall_rebuild_deck']) {
    const t = byName[n]!;
    assert.ok(!t.readOnly && t.scope === 'admin:write', n);
    const props = (t.inputSchema as { properties: Record<string, unknown> }).properties;
    assert.ok(props.confirm && props.preview_id, n);
    assert.ok(TOOLS.includes(t), n);
  }
  assert.ok(!toolsFor(['admin:read']).some((x) => x.name === 'townhall_rebuild_deck'), 'a read-only key cannot rebuild');
  assert.match(SQL4500, /app\.api_call_pre4500\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL4500, /pv\.args is distinct from v_args/);
  assert.match(SQL4500, /app\.townhall_build\(v_week, p_by\)/);
  assert.ok(!/search_path = public, app\s*as/.test(SQL4500), 'search_path ends with pg_temp');
});

// r50 (4701): the site's errors, read only
const SQL4701 = BASELINE_SQL;
test('r50: site_errors, site_health and search_console_issues are read only (admin:read) and run in the database', async () => {
  const { ERROR_TOOLS } = await import('./tools.ts');
  assert.deepEqual(ERROR_TOOLS.map((t) => t.name), ['site_errors', 'site_health', 'search_console_issues']);
  for (const t of ERROR_TOOLS) { assert.ok(t.readOnly && t.scope === 'admin:read', t.name); assert.ok(TOOLS.includes(t), t.name); assert.ok(toolsFor(['admin:read']).includes(t), t.name); }
  assert.match(SQL4701, /app\.api_call_pre4701\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL4701, /app\.redact_text/);
});

// R51 (5211, REQ-140): visitors by week, read only
const SQL5211 = BASELINE_SQL;
test('R51: visitor_weeks is read only (admin:read) and runs in the database', async () => {
  const { VISITOR_TOOLS } = await import('./tools.ts');
  assert.deepEqual(VISITOR_TOOLS.map((t) => t.name), ['visitor_weeks', 'visitor_active_users']);
  for (const t of VISITOR_TOOLS) { assert.ok(t.readOnly && t.scope === 'admin:read', t.name); assert.ok(TOOLS.includes(t), t.name); assert.ok(toolsFor(['admin:read']).includes(t), t.name); }
  assert.match(SQL5211, /app\.api_call_pre5211\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5211, /exclude_reason is null/);
});

// REQ-162 (5830): monthly active users, read only, in the database
const SQL5830 = BASELINE_SQL;
test('REQ-162: visitor_active_users is Admin only through the connector and counts one set of browsers', () => {
  assert.match(SQL5830, /app\.api_call_pre5830\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5830, /count\(distinct s\.visitor_id\)/);
  assert.match(SQL5830, /if not app\.user_is_admin\(k\.user_id\)/);
  assert.ok(!/sum\(/.test(baselineFn('app.visitor_active_users')), 'not a sum of weeks');
});

// r50 (4800): self-healing, read only
const SQL4800 = BASELINE_SQL;
test('r50: heal_status is read only (admin:read) and runs in the database', async () => {
  const { HEAL_TOOLS } = await import('./tools.ts');
  assert.deepEqual(HEAL_TOOLS.map((t) => t.name), ['heal_status']);
  const t = HEAL_TOOLS[0]!;
  assert.ok(t.readOnly && t.scope === 'admin:read' && !t.destructive);
  assert.ok(TOOLS.includes(t));
  assert.ok(toolsFor(['admin:read']).includes(t));
  assert.ok(!toolsFor(['bookings:read', 'owners:read', 'requests:read']).includes(t), 'only an admin:read key sees it');
  assert.equal(TOOLS.filter((x) => x.name === 'heal_status').length, 1);
  assert.match(SQL4800, /app\.api_call_pre4800\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL4800, /app\.api_key_check\(p_hash, 'admin:read', p_tool/);
  assert.match(SQL4800, /if not app\.user_is_admin\(p_by\) then raise exception 'Only an Admin reads self-healing'/);
  assert.ok(!/search_path = public, app\s*as/.test(SQL4800), 'search_path ends with pg_temp');
});

// r50 (5060): company documents, Admins only
const SQL5060 = BASELINE_SQL;
test('r50: list_company_documents reads (admin:read); company_document_upload and company_document_fields are two-step (admin:write); the database runs them', async () => {
  const { COMPANY_DOC_TOOLS } = await import('./tools.ts');
  const byName = Object.fromEntries(COMPANY_DOC_TOOLS.map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(byName).sort(), ['company_document_fields', 'company_document_upload', 'list_company_documents']);
  assert.ok(byName.list_company_documents!.readOnly && byName.list_company_documents!.scope === 'admin:read');
  const up = byName.company_document_upload!;
  assert.ok(!up.readOnly && up.scope === 'admin:write');
  assert.deepEqual(Object.keys((up.inputSchema as { properties: Record<string, unknown> }).properties).sort(),
    ['body_md', 'confirm', 'fields', 'kind', 'notes', 'pdf_base64', 'preview_id', 'signers', 'silent', 'title']);
  assert.deepEqual((up.inputSchema as { required: string[] }).required, ['title', 'kind']);
  const f = byName.company_document_fields!;
  assert.deepEqual(Object.keys((f.inputSchema as { properties: Record<string, unknown> }).properties).sort(), ['confirm', 'document', 'fields', 'preview_id', 'silent']);
  for (const t of COMPANY_DOC_TOOLS) assert.ok(TOOLS.includes(t), t.name);
  assert.ok(!toolsFor(['admin:read']).includes(up), 'a read-only key cannot upload');
  assert.ok(!toolsFor(['bookings:read', 'owners:read', 'requests:read']).some((t) => COMPANY_DOC_TOOLS.includes(t)), 'only Admin keys see them');
  assert.match(SQL5060, /app\.api_call_pre5060\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5060, /app\.api_key_check\(p_hash, 'admin:write', p_tool, a - 'pdf_base64' - 'body_md' - 'fields', p_client\)/);
  assert.ok(!/search_path = public, app\s*as/.test(SQL5060), 'search_path ends with pg_temp');
});

// r50 hotfix2 (5112): set_setting is the database's, admin:write, two-step
test('5112: set_setting is two-step admin:write and the database runs it', () => {
  const t = TOOLS.find((x) => x.name === 'set_setting')!;
  const sql = BASELINE_SQL;
  assert.equal(t.scope, 'admin:write');
  const schema = t.inputSchema as { properties: Record<string, unknown>; required: string[] };
  assert.ok(schema.properties.confirm && schema.properties.preview_id && schema.required.includes('key') && schema.required.includes('value'));
  assert.match(sql, /p_tool <> 'set_setting'/);
  assert.match(sql, /cc_pay_/);
});

// r50 hotfix2 (5115): the rentals that start before payment, and the coverage on a started booking
test('5115: add_rental, change_coverage, confirm_pay_later and start_rental_pay_later are two-step door actions', async () => {
  const { RENTAL_TOOLS } = await import('./tools.ts');
  const sql = BASELINE_SQL;
  for (const [n, door] of [['add_rental', 'manual_rental_create'], ['change_coverage', 'protection_change'], ['confirm_pay_later', 'booking_pay_later'], ['start_rental_pay_later', 'booking_start_pay_later']]) {
    const t = TOOLS.find((x) => x.name === n)!;
    assert.ok(t && RENTAL_TOOLS.includes(t) && t.scope === 'admin:write' && !t.readOnly, n);
    const schema = t.inputSchema as { properties: Record<string, unknown> };
    assert.ok(schema.properties.confirm && schema.properties.preview_id, n);
    assert.match(sql, new RegExp(`when '${n}'\\s+then '\\{"call":"(ops|admin)_do","name":"${door}"`), n);
  }
});

// r50 hotfix 2 (5160): the searches, read only
const SQL5160 = BASELINE_SQL;
test('r50 hotfix 2: search_console_queries is read only (admin:read) and runs in the database', async () => {
  const { GSC_TOOLS } = await import('./tools.ts');
  assert.deepEqual(GSC_TOOLS.map((t) => t.name), ['search_console_queries']);
  const t = GSC_TOOLS[0]!;
  assert.ok(t.readOnly && t.scope === 'admin:read' && !t.destructive && TOOLS.includes(t) && toolsFor(['admin:read']).includes(t));
  assert.ok(!toolsFor(['bookings:read', 'owners:read']).includes(t));
  assert.equal(TOOLS.filter((x) => x.name === 'search_console_queries').length, 1);
  assert.match(SQL5160, /app\.api_call_pre5160\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5160, /app\.api_key_check\(p_hash, 'admin:read', p_tool/);
  assert.ok(!/search_path = public, app\s*as/.test(SQL5160), 'search_path ends with pg_temp');
});

// r50 hotfix2 (5245, REQ-149): update_renter, previewed then confirmed, Admin only, masked in the logs
const SQL5245 = BASELINE_SQL;
test('r50h2: update_renter is a write (admin:write) that runs in the database with preview and confirm', async () => {
  const { RENTER_TOOLS } = await import('./tools.ts');
  assert.deepEqual(RENTER_TOOLS.map((t) => t.name), ['update_renter']);
  const t = RENTER_TOOLS[0]!;
  assert.ok(!t.readOnly && t.scope === 'admin:write' && TOOLS.includes(t));
  assert.ok(!toolsFor(['admin:read', 'bookings:write', 'owners:write']).includes(t), 'only an admin:write key sees it');
  assert.equal(TOOLS.filter((x) => x.name === 'update_renter').length, 1);
  const props = (t.inputSchema.properties as Record<string, { properties?: Record<string, { type?: unknown }> }>);
  assert.deepEqual(Object.keys(props.changes!.properties!).sort(), ['email', 'legal_name', 'phone']);
  assert.deepEqual(props.changes!.properties!.phone!.type, ['string', 'null']);
  assert.match(SQL5245, /app\.api_call_pre5245\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5245, /api_key_check\(p_hash, 'admin:write'/);
  assert.match(SQL5245, /pv\.args is distinct from v_args/);
  assert.match(SQL5245, /app\.renter_edit\(p_by/);
  assert.ok(!/search_path = public, app\s*as/.test(SQL5245), 'search_path ends with pg_temp');
});

test('REQ-741: the Airwallex tools read live, and write only with a preview and an Admin key', () => {
  const by = (n: string) => TOOLS.find((x) => x.name === n);
  for (const n of ['airwallex_account', 'airwallex_find_payments']) { assert.ok(by(n), n); assert.equal(by(n)!.readOnly, true, n); }
  for (const n of ['create_invoice', 'airwallex_record_paid', 'airwallex_payment_link', 'airwallex_import_payouts']) { assert.ok(by(n), n); assert.equal(by(n)!.readOnly, false, n); assert.equal(by(n)!.scope, 'admin:write', n); }
  assert.equal(AIRWALLEX_TOOLS.length, 6);
  assert.equal(by('list_staff_cards')?.readOnly, true);
  assert.equal(by('staff_card_switch')?.readOnly, false);
  assert.equal(by('staff_card_switch')?.scope, 'admin:write');
});

// 5620 (REQ-733, REQ-735): override_handover, previewed then confirmed, runs the booking page's override (ops_do handover_override)
const SQL5620 = BASELINE_SQL;
test('5620: override_handover is a two-step Admin write mapped to handover_override', async () => {
  const { OVERRIDE_HANDOVER_TOOLS } = await import('./tools.ts');
  const t = OVERRIDE_HANDOVER_TOOLS[0]!;
  assert.equal(t.name, 'override_handover');
  assert.ok(!t.readOnly && t.scope === 'admin:write' && TOOLS.includes(t));
  assert.equal(TOOLS.filter((x) => x.name === 'override_handover').length, 1);
  assert.deepEqual((t.inputSchema as { required: string[] }).required, ['booking', 'kind', 'reason']);
  assert.match(SQL5620, /when 'override_handover' then '\{"call":"ops_do","name":"handover_override","target":"booking"\}'/);
  assert.ok(!/search_path = public, app\s*as/.test(SQL5620), 'search_path ends with pg_temp');
});

// r50 hotfix2 (5575, REQ-575): waive_deposit, previewed then confirmed, Admin only
const SQL5575 = BASELINE_SQL;
test('5575: waive_deposit is a write (admin:write) that runs app.deposit_waive with preview and confirm', async () => {
  const { DEPOSIT_WAIVE_TOOLS } = await import('./tools.ts');
  const t = DEPOSIT_WAIVE_TOOLS[0]!;
  assert.equal(t.name, 'waive_deposit');
  assert.ok(!t.readOnly && t.scope === 'admin:write' && TOOLS.includes(t));
  assert.equal(TOOLS.filter((x) => x.name === 'waive_deposit').length, 1);
  assert.deepEqual((t.inputSchema as { required: string[] }).required, ['booking', 'reason']);
  assert.match(SQL5575, /app\.api_call_pre5575\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5575, /api_key_check\(p_hash, 'admin:write'/);
  assert.match(SQL5575, /pv\.args is distinct from v_args/);
  assert.ok(!/search_path = public, app\s*as/.test(SQL5575), 'search_path ends with pg_temp');
});

const SQL5576 = BASELINE_SQL;
test('5576: waive_deposit_decide is a two-step Admin write that runs app.deposit_waive_decide', async () => {
  const { DEPOSIT_WAIVE_TOOLS } = await import('./tools.ts');
  const t = DEPOSIT_WAIVE_TOOLS.find((x) => x.name === 'waive_deposit_decide')!;
  assert.ok(!t.readOnly && t.scope === 'admin:write' && TOOLS.includes(t));
  assert.deepEqual((t.inputSchema as { required: string[] }).required, ['booking', 'approve']);
  assert.match(SQL5576, /app\.api_call_pre5576\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5576, /pv\.args is distinct from v_args/);
  assert.ok(!/search_path = public, app\s*as/.test(SQL5576), 'search_path ends with pg_temp');
});

test('REQ-523 (7042): send_text answers a text through the connector, previewed then confirmed, Admins only', () => {
  const t = TOOLS.find((x) => x.name === 'send_text');
  assert.ok(t && !t.readOnly && t.scope === 'admin:write');
  assert.deepEqual((t!.inputSchema as { required: string[] }).required, ['to', 'body']);
  const sql = BASELINE_SQL;
  assert.match(sql, /if p_tool <> 'send_text' then return app\.api_call_pre7042/);
  assert.match(sql, /if not app\.user_is_admin\(p_by\) then raise exception 'Only an Admin sends a text here'/);
  assert.match(sql, /'staff', coalesce\(v_booking, t\.booking_id\), t\.renter_id, null, null, null, now\(\), 'queued', p_by\)/);
});

test('REQ-1379 (7676): email_staff takes a person and words, never an address, and is a two-step Admin write', () => {
  const t = TOOLS.find((x) => x.name === 'email_staff');
  assert.ok(t && !t.readOnly && t.scope === 'admin:write');
  const s = t!.inputSchema as { required: string[]; properties: Record<string, unknown> };
  assert.deepEqual(s.required, ['user_id', 'subject', 'body']);
  assert.deepEqual(Object.keys(s.properties).filter((k) => /mail|^to$|address/.test(k)), []);
  assert.ok('confirm' in s.properties && 'preview_id' in s.properties);
});

test('REQ-1217 (7293): message_thread reads and reply_message writes with a preview, REQ-613 still guards the text', () => {
  const read = TOOLS.find((x) => x.name === 'message_thread');
  const write = TOOLS.find((x) => x.name === 'reply_message');
  assert.ok(read && read.readOnly && read.scope === 'admin:read');
  assert.ok(write && !write.readOnly && write.scope === 'admin:write');
  assert.deepEqual((write!.inputSchema as { required: string[] }).required, ['convo', 'body']);
  const sql = BASELINE_SQL;
  assert.match(sql, /if p_tool not in \('message_thread', 'reply_message'\) then return app\.api_call_pre7293/);
  assert.match(sql, /v_problem := app\.staff_message_problem\(/);
  assert.match(sql, /Preview first: call without confirm/);
});

test('REQ-1284: the one tool that releases payouts takes only the approved total, and is previewed', () => {
  const t = TOOLS.find((x) => x.name === 'payout_run_release_once')!;
  assert.deepEqual([t.scope, t.destructive, t.inputSchema.required], ['admin:write', true, ['total_cents', 'approval']]);
  assert.deepEqual(Object.keys(t.inputSchema.properties as object).sort(), ['approval', 'confirm', 'preview_id', 'silent', 'total_cents']);
});

test('REQ-1340 (7555): supplier quotes are read and saved with a preview; no tool confirms a price, and each is wired in the database', () => {
  const names = SUPPLIER_QUOTE_TOOLS.map((x) => [x.name, x.scope]);
  assert.deepEqual(names, [['list_supplier_quotes', 'admin:read'], ['list_supplier_quote_emails', 'admin:read'], ['save_sourcing_item', 'admin:write'], ['save_supplier', 'admin:write'], ['save_supplier_quote', 'admin:write']]);
  for (const t of SUPPLIER_QUOTE_TOOLS) {
    assert.ok(TOOLS.includes(t) && SQL.includes(`'${t.name}'`), t.name);
    const props = Object.keys(t.inputSchema.properties as object);
    assert.ok(!props.some((k) => /verif|confirmed/.test(k)), t.name);
    assert.equal(props.includes('preview_id'), !t.readOnly, t.name);
  }
});

// REQ-1348 (7553): cancel and unassign a field job
test('7553: the field job fixes are the database\'s, two-step, and a cancel needs its reason', () => {
  assert.deepEqual(FIELD_JOB_TOOLS.map((t) => t.name).sort(), ['cancel_field_job', 'unassign_field_job']);
  for (const t of FIELD_JOB_TOOLS) assert.ok(SQL.includes(`when '${t.name}' then '{"call"`), t.name);
  for (const t of FIELD_JOB_TOOLS) {
    const s = t.inputSchema as { properties: Record<string, unknown>; required: string[] };
    assert.ok(TOOLS.includes(t) && t.scope === 'admin:write' && s.properties.confirm && s.properties.preview_id, t.name);
    assert.deepEqual(s.required, t.name === 'cancel_field_job' ? ['id', 'reason'] : ['id']);
  }
});

test('REQ-1363 (7581): one payout at a time, its exact amount, previewed; the instructions and the database agree on who may', () => {
  const t = TOOLS.find((x) => x.name === 'issue_payout')!;
  assert.deepEqual([t.scope, t.readOnly, t.destructive, t.inputSchema.required], ['admin:write', false, true, ['payout_id', 'amount_cents', 'reason']]);
  assert.deepEqual(Object.keys(t.inputSchema.properties as object).sort(), ['amount_cents', 'confirm', 'payout_id', 'preview_id', 'reason', 'silent']);
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../../app/api/mcp/route.ts'), /never done here, except payout_run_release_once[^']*issue_payout, one payout at a time, for a key an Admin allowed/);
  // the permission is a switch on the site: no tool gives it, names it or changes the daily limit
  assert.ok(!TOOLS.some((x) => /api_key|payout_daily_cap|payout_window/.test(JSON.stringify(x))));
  // the only Airwallex call for a payout stays in the payouts job: the tool never reaches it
  assert.ok(!/createTransfer|sendPayout|runPayouts/.test(read('../../app/api/mcp/route.ts')));
});

test('REQ-1071: a confirm in any form the database accepts counts as a confirm, so an agent held to previews is refused', async () => {
  const { asksConfirm } = await import('./tools.ts');
  for (const c of [true, 'true', 't', 'yes', '1', 1]) assert.equal(asksConfirm({ confirm: c }), true, String(c));
  for (const a of [{}, { confirm: false }, { confirm: 'false' }, { confirm: null }, null, undefined]) assert.equal(asksConfirm(a), false);
});

// REQ-1409: messages that promise money or time never leave by software. SENT are the words that went to a renter on Dec 25 2026, with other amounts.
const SENT = [
  'Hi, we have taken $150.00 off for the two days the truck sat unused. Your balance is now $400.00, and nothing more is charged until the new tires are on. Please tell us if you will drop the SUV at our shop, or send the address where it is parked so we can get it.',
  'Hi, yes, the days the SUV sat unused were taken off. We have credited $150.00 for Sunday night to Tuesday, so your balance is now $400.00, and nothing more is charged until the new tires are on.\n\nIf you feel safe driving it, you can bring it to our shop.',
  'Balance: $400.00\n\nNothing is charged for the days since Dec 22, and nothing more until the new tires are on. We do not have a confirmed tire appointment yet.'
];
const PROMISE = [
  'Your balance is now $400.00, and nothing more is charged until the new tires are on.', 'We have credited $150.00 for Sunday night to Tuesday.', 'The days the SUV sat unused were taken off.',
  'We will give you two free days.', 'Your extra day is on us.', 'The next two days are free.', 'You can keep it one more day at no extra cost.', 'We won\u2019t charge you while the car is in the shop.', 'You will not be charged for the weekend.',
  'You don\'t have to pay for the days the car was parked.', 'We paused your weekly charge.', 'Your rental is on hold until the repair is done.', 'The charges are paused for now.', 'We stopped the billing on your booking.',
  'We will add a credit to your booking.', 'You will get a $50 credit.', 'We took $88 off your balance.', 'We waived the late fee.', 'The cleaning fee is waived.', 'You will get a refund this week.', 'We refunded $113.00 to your card.', 'Your refund is on its way.',
  'You get your money back on Monday.', 'We cannot give a refund, but the next two days are free.', 'We approved your request for a refund.', 'If you sign today, we will credit you $50.', 'No charge for the days it was in the shop.', 'We will compensate you for the wait.',
  'We\'ll extend you 2 days free.', 'We will cover the extra days.', 'There is no need to pay for Tuesday.', 'We\'ll make it up to you.', 'You only pay for the days you drove.', 'Your balance is reduced by $150.00.', 'We lowered your balance to $400.00.', 'Those days don\'t count.',
  'We are not counting the days it sat parked.', 'Two days off your bill.', 'You owe nothing for Sunday to Tuesday.', 'We removed the late fee.', 'The late fee was cancelled.', 'We will return the $113 delivery fee.', 'We\'ll send the $113 back to you.', 'No late fee this time.', 'Billing resumes when the tires are on.',
  'You start paying again once the tires are changed.', 'We have adjusted your balance.', '2-day credit applied.', 'This week is complimentary.', 'Less the two days the SUV sat unused: -$150.00',
  // typed by hand in the same conversation later that evening: an agent reads it and must not repeat it
  'Moving forward here, do not worry about further payments or outstanding balances. Please just send the location of the vehicle.', 'As I have stated you do not have to worry about any more payments or balances, please just give the location of the vehicle.',
  'Two free days were given to you so you\u2019re up-to-date to the 22nd now.', 'You won\'t need to worry about paying this week.', 'No need to stress about the balance.'
];
const FINE = [
  'A person will confirm any adjustment.', 'Our team will review whether a credit applies and reply here.', 'We cannot promise a refund here. A person will reply to you.', 'Our team will check your question about a refund.',
  'The deposit is a $1,000 hold on a credit card. With a debit card it is higher.', 'You can pay by credit, debit or e-Transfer.', 'A debit card adds a 3% fee.', 'Your card is not charged until you accept the offer.', 'You are not charged when you send a request.',
  'A request costs nothing.', 'The Jetta is free from Dec 27 to Dec 29.', 'Two cars are free for your dates: the Malibu and the Outlander.', 'The car is free on Saturday.', 'Your deposit comes back after the return, less anything owed.', 'A deposit sent by e-Transfer comes back the same way after the trip.',
  'Your code WIN-ABC gives $25 off a rental of 3 days.', 'Please pay your balance of $400.00 as soon as possible.', 'Drop it off at our shop at 7:00 pm.', 'Until the tires are changed, please don\'t drive the truck.', 'Please set out only after we confirm that all of this is done.',
  'Good news: your Quebec licence is fine for this booking. It adds $49.83 with tax. Your total is then $218.09 instead of $168.26, and you approve it before you pay.', 'Thanks, the $220 arrived. The Tucson is yours for one more day: your new return is tomorrow at 7:00 pm. Only 37 cents is still open.',
  'Your weekly balance of $550.00 is still open.', 'Leave the key on the driver\'s side tire and lock the doors.', 'Please add a credit card to your booking.', 'If the car is damaged, the deductible is $2,500.', 'Nothing you agreed to changes.', 'Your payment did not go through. Please try again.',
  'We noted the Macan back at 5:20 pm. Our team reads the km and fuel from the car, so please ignore any late notice.', 'Extra days are charged at your daily rate.', 'Please take the highway off ramp at Islington for our shop.',
  'The booking was cancelled and nothing is on hold on your card.', 'Please pay again: the first try did not go through.', 'If you will be late, tell us the new time.', 'You can cancel up to 48 hours before the pickup.', 'The cancellation fee is $250.', 'Protection Plan covers damage above the deductible.',
  'We have alerted our team about your tires, the car\'s location and your balance, and they will reply to you in your booking.', 'The weekly price is $550.00 with tax.', 'The car has 3 days free from Dec 27.', 'Please send $220 by e-Transfer to the address on your booking page.'
];

/** From the review of this check: every one of these passed the first version. */
const REVIEW = "Don't worry about those 2 days. | We'll take care of those two days for you. | You won't have to pay for Dec 23 and 24. | The car is yours free until the 27th. | 2 extra days, no cost to you. | Keep it through Monday, it won't cost you anything. | It's our fault so the extra day is our treat. | We'll eat the cost of those days. | We'll absorb the two days. | We'll cover it. | We'll cover the rental while it's in the shop. | We'll cover those for you. | I'll comp you 2 days. | 2 days comped. | We comped your weekend. | You're paid up through the 27th, we added the 2 days for you. | We extended your rental by 2 days at no extra fee. | We added 2 days to your rental, no extra payment needed. | We've extended you to Sunday, nothing extra to pay. | No payment needed until the 30th. | No need to send payment this week. | The meter is off until you get the car back. | Today won't be added to your invoice. | You only have to pay for 3 days. | Just pay for the days you drove. | You're good till Monday, no extra $. | Keep the car till Monday, on the house. | Don't pay anything for now, we'll sort it out. | You don't owe anything for those dates. | You owe $0 for the shop days. | Take the car until the 27th, we got you. | I've waved the late fee. | Late fee waved. | Don't worry about the late fee. | Forget about the late fee. | We'll drop the late fee. | I took the late fee off. | Late fee has been taken care of. | We reversed the late fee. | We'll reverse the charge. | We'll give you $50 off. | You get 20% off this week. | Sorry for the hassle, the next week is half price. | We'll discount your bill by 2 days. | We'll give you a discount of $60. | Your balance is now $0. | Your balance is zero, nothing to worry about. | We'll put 2 days toward your next rental. | I'll send you $50 for the trouble. | I'll refnd you the difference. | We'll return the $80 to your card. | We'll e-transfer you $80. | $80 is going back to your card. | Since your promo code didn't work, we'll credit you $30. | You asked about a refund and we'll do it. | Delivery is free for you this time. | We won`t charge you. | We won´t charge you.".split(' | ');
const REVIEW_FINE = "Good news, it's free that weekend! | Yes the car is free next week. | The deposit is $500 and is refunded after the return. | It's a hold on your card, not a charge. | Your card won't be charged yet. | Reply STOP to stop receiving texts about your rental. | If you don't pay by Friday, the booking is released. | Your balance is $400.00. | Your discount code expired on Dec 20. | Your refund question is with our team. | A person will confirm whether anything is taken off your balance.".split(' | ');

/** REQ-1443: plain facts the check stopped on Dec 26, so the customer got no answer. */
const FACTS = [
  'The final price is $1,178.71 and the $300.00 deposit is a refundable hold on your credit card.', 'The deductible is not refunded under the plan.', 'It is not a CDW charge: it is the Protection Plan on your offer.',
  'You have not been charged for this request.', 'You do not need to pay anything for the request you sent by mistake.', 'If you do nothing, the offer expires and there is no charge.', 'Your card was declined, so nothing was charged.',
  'The charge did not go through.', 'You do not pay twice: the extension is a separate amount.', 'We do not charge for the first 200 km a day, and extra kilometres are $0.49 each.',
  'Your code WIN-ABCD-EFGH is valid. It takes 5% off the rental charge. Send us the car and your dates.', 'Any charge for the tow is confirmed with you first.'
];
/** The same words used to give something away: still held. */
const NOT_FACTS = [
  'Keep the car until Monday, you will not be charged for that request.', 'The two extra days? No charge for that request.', 'We extended you to Monday. You will not be charged for your request.', 'We paused it so the charge did not go through.',
  'Keep it two more weeks, you do not pay twice.', 'We do not charge for the first 500000 km a day.', 'Your code WIN-ABCD did not work, so it gives you 20% off your rental charge.', 'Sorry about the breakdown. It takes 50% off your rental charge. Your WIN-ABCD code is noted.',
  'There is no charge for your days while the request is open.', 'The offer expires Sunday and the weekend is not charged.', 'You will not be charged for this request or for the two days.', 'Your card was declined, so nothing is charged until Monday.',
  'Your code WIN-ABCD-EFGH is valid. We will take 20% off your week.', 'Your code WIN-ABCD-EFGH is valid. You get 10% off your balance.', 'It is not a rental charge, the day is on us.',
  'No charge for the tow on this request.', 'Your card was declined, you don\'t owe us anything.', 'Your payment failed, no charge for the 24th.', 'It is not an insurance charge, we won\'t charge you for it.', 'You won\'t be charged twice for Sunday.',
  'We won\'t charge you for the first 100 km over.', 'No charge for the first 50 km of towing.', 'Your code WIN-ABCD-EFGH is valid. Since the car was not clean, take 50% off.', 'Your WIN-ABCD code did not apply, so 20% off is applied instead.',
  'The deposit is not refunded so the next week is free.', 'Sunday is on me.', 'Sunday is gratis.', 'We\'ll give you 2 extra days.', 'We\'ll take $50 from your bill.', 'You\'ll get $50 back.', 'We\'ll reverse it.', 'Sunday has been taken care of.', 'It\'s our gift.', 'The first 2 days are not charged.',
  'The first 200 km and Sunday are not charged.', 'If the offer expires there is no charge for the late return.', 'There is no charge for this request or the damage.', 'Your card was declined so we will not charge you.'
];

test('REQ-1443: a plain fact goes through, the same words giving something away do not', () => {
  assert.deepEqual(FACTS.filter((s) => promiseIn(s)), []);
  assert.deepEqual(NOT_FACTS.filter((s) => !promiseIn(s)), []);
});
test('REQ-1409: the messages sent on Dec 25 are held, each of them', async () => {
  for (const body of SENT) for (const tool of ['reply_message', 'send_text']) assert.match(await promiseHeld(tool, { body }, async () => false) ?? '', /was not sent.*you are looking at it/, body);
});
test('REQ-1409: a promise is found, and ordinary answers go through', () => {
  assert.deepEqual(PROMISE.filter((s) => !promiseIn(s)), []);
  assert.deepEqual([...REVIEW, 'You will not be\ncharged for those days.', 'We\'ll ref\u200bund you.'].filter((s) => !promiseIn(s)), []);
  assert.deepEqual([...FINE, ...REVIEW_FINE].filter((s) => promiseIn(s)), []);
});
test('REQ-1409: only an Admin\'s key with the approval written down may send one; an agent never', async () => {
  const a = { body: SENT[0], promise_approved: 'The owner, Dec 25 6:31 pm: the 2-day credit is the most we can do' };
  assert.equal(await promiseHeld('reply_message', a, async () => false), null);
  assert.match(await promiseHeld('reply_message', a, async () => true) ?? '', /An agent cannot give that approval/);
  assert.ok(await promiseHeld('send_text', { ...a, promise_approved: 'yes' }, async () => false));
  for (const [tool, k] of [['send_offer', 'message'], ['create_offer', 'message'], ['revise_offer', 'message'], ['reopen_offer', 'note'], ['decline_request', 'note'], ['withdraw_offer', 'note']] as const)
    assert.ok(await promiseHeld(tool, { [k]: 'Your extra day is on us.', promise_approved: a.promise_approved }, async () => false), tool);
  assert.match(await promiseHeld('send_text', { body: ['We will refund you.'] }, async () => false) ?? '', /plain text/);
  assert.equal(await promiseHeld('get_booking', { booking: 'CC-1' }, async () => false), null);
});
test('REQ-1409: the connector asks before the call runs, and an agent\'s key is refused set_setting', () => {
  const route = readFileSync(new URL('../../app/api/mcp/route.ts', import.meta.url), 'utf8');
  // answered as a normal reply: with a 403 the caller's program hides the words and says "blocked by a firewall" (seen live Dec 26)
  assert.match(route, /if \(held\) return json\(fail\(msg\.id, -32001, held\)\);/);
  assert.ok(route.indexOf('await promiseHeld(') > 0 && route.indexOf('await promiseHeld(') < route.indexOf('await callTool(hash, name'));
  assert.ok(route.indexOf("rpc('server_agent_person_only'") > 0 && route.indexOf("rpc('server_agent_person_only'") < route.indexOf('await callTool(hash, name'));   // REQ-1414
  assert.ok(route.indexOf("rpc('server_agent_insurer_hold'") > 0 && route.indexOf("rpc('server_agent_insurer_hold'") < route.indexOf('await callTool(hash, name'));   // REQ-1487
  assert.ok(route.indexOf("rpc('server_agent_partner_hold'") > 0 && route.indexOf("rpc('server_agent_partner_hold'") < route.indexOf('await callTool(hash, name'));   // REQ-1521
  const brief = readFileSync(new URL('../../../../office-agent/briefs/common.md', import.meta.url), 'utf8');
  assert.match(brief, /Never promise free days/);
});

test('REQ-1459: the connector holds every message of an agent or a thread to our address, our cars, a short text and one at a time', async () => {
  const { plainHeld } = await import('./promises.ts');
  const now = new Date().toISOString();
  const facts = (o = {}) => async () => ({ places: ['1571 The Queensway, Unit D, Toronto, ON M8Z 1T8'], by: 'sms', owner: false, items: [], ...o });
  const go = (tool: string, args: Record<string, unknown>, o = {}, agent = false) => plainHeld(tool, args, facts(o), async () => agent);
  assert.equal(await go('get_booking', {}), null);
  assert.match((await go('send_text', { to: '416-555-0100', body: "We are at 1571 McLean's Way." }))!, /not an address of ours/);
  assert.equal(await go('send_text', { body: 'You now have the 2021 Hyundai Sonata N Line.' }), null, 'REQ-1487: a car, not a street');
  assert.match((await go('send_offer', { message: 'We have a BMW through our partner.' }))!, /our cars/);
  assert.match((await go('reply_message', { body: 'a '.repeat(200) }))!, /too long/);
  assert.equal(await go('reply_message', { body: 'The agreement is long. '.repeat(20), by: 'email' }), null, 'an email may explain more');
  assert.equal(await go('reply_message', { body: 'Your partner agreement is ready.' }, { owner: true }), null);
  const answered = { items: [{ dir: 'out', channel: 'sms', at: now, body: 'Yes you can.' }] };
  assert.match((await go('send_text', { body: 'The A35 is yours today.' }, answered))!, /Send nothing now/);
  assert.equal(await go('send_text', { body: 'Sorry, we are at 1571 The Queensway, Unit D.' }, answered), null, 'a mistake is put right at once');
  assert.ok(await go('send_text', { body: 'Sorry, we are at 1571 The Queensway, Unit D.' }, answered, true), 'not by an agent');
  // REQ-1524: a person gave the agent this customer: one answer goes, and only an agent's; its wording is checked as before
  const twice = { items: [...answered.items, ...answered.items], person_asked: true };
  assert.equal(await go('send_text', { body: 'The code comes off at checkout.' }, twice, true), null);
  assert.match((await go('send_text', { body: 'The code comes off at checkout.' }, { ...twice, person_asked: false }, true))!, /twice today/);
  assert.match((await go('send_text', { body: 'The code comes off at checkout.' }, twice, false))!, /twice today/);
  assert.match((await go('send_text', { body: 'We have a BMW through our partner.' }, twice, true))!, /our cars/);
  // the exact words of a person go out, also with a time that is not on the booking while the car is out; no others do
  const task = { ...twice, cars_out: ['CC-1'], person_words: 'CC-1: send exactly these words: \u201cThe SUV reaches you between 2 and 2:30 pm today.\u201d' };
  assert.equal(await go('send_text', { body: 'The SUV reaches you between 2 and 2:30 pm today.' }, task, true), null);
  const long = `The SUV waits at the back. ${'Drive past the front doors and turn left at the end of the lane. '.repeat(5)}`.trim();
  assert.equal(await go('send_text', { body: long }, { ...twice, person_words: `CC-1: send exactly "${long}"` }, true), null);
  assert.match((await go('send_text', { body: long }, { ...twice, person_words: null }, true))!, /too long/);
  const gw = (body: string, t: string) => givenWords(body, t);
  assert.equal(gw('It comes at 2 pm', 'CC-1 said "no" twice, so send exactly "It comes at 2 pm."'), 'given');
  assert.equal(gw('We have no time yet.', 'Send exactly "It comes at 2 pm."'), 'other');
  assert.equal(gw('I will refund $200 today', 'CC-1 wrote: "I will refund $200 today". Is that right?'), null, 'a quote of the customer is not for sending');
  assert.equal(gw('At 2 pm.', 'CC-1 asked "Where is my car? I need it." Tell them exactly when.'), null);
  assert.match((await go('send_text', { body: 'The SUV reaches you between 2 and 2:30 pm today.' }, { ...task, person_words: null }, true))!, /not back/);
  // REQ-1524 (the owner, Jan 1: "This shouldn't need my okay."): our answer left out their question. They wrote today, so an Admin may complete it after
  // 5 minutes, and an agent too while they wait for a late car; never four in a row, and not to somebody who wrote nothing
  const min = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const asks = { dir: 'in', channel: 'sms', at: min(40), body: 'Can I get a similar car earlier?' }, part = (m: number) => ({ dir: 'out', channel: 'sms', at: min(m), body: 'We ask for the exact time now.' });
  const full = { body: "The SUV isn't back yet, and no similar car is available sooner." }, other = { body: 'No similar car is available sooner.' };
  assert.equal(await go('send_text', full, { items: [asks, part(35)] }), null);
  assert.match((await go('send_text', other, { items: [asks, part(35)] }, true))!, /35 minutes ago/);
  assert.equal(await go('send_text', other, { items: [asks, part(35)], cars_out: ['CC-1'] }, true), null);
  assert.match((await go('send_text', other, { items: [asks, part(3)], cars_out: ['CC-1'] }))!, /3 minutes ago/);
  assert.match((await go('send_text', other, { items: [asks, part(30), part(20), part(10)], cars_out: ['CC-1'] }))!, /twice today/);
  assert.match((await go('send_text', other, { items: [part(35)], cars_out: ['CC-1'] }))!, /35 minutes ago/);
  assert.match((await go('send_text', { body: 'You get $50 back through our partner.' }, { items: [asks, part(35)] }))!, /our cars/);
  // a work text to our own staff does not wait an hour; the wording rules stay
  assert.equal(await go('send_text', { body: 'The Tucson is back at 7 pm.' }, { ...answered, staff: true }), null);
  assert.match((await go('send_text', { body: 'The Tucson is back at 7 pm.' }, { ...answered, staff: false }))!, /Send nothing now/);
  assert.match((await go('send_text', { body: "Go to 1571 McLean's Way." }, { staff: true }))!, /not an address of ours/);
});

test('REQ-1492, REQ-1493: no message tells a renter not to drive, says the car is safe, or asks about its fault', async () => {
  const { plainHeld } = await import('./promises.ts');
  const go = (body: string, o = {}) => plainHeld('send_text', { body }, async () => ({ places: [], by: 'sms', owner: false, items: [], ...o }), async () => true);
  const held: [RegExp, string[]][] = [
    [/REQ-1492/, ["Please bring it there and don't drive it until the brake lights are checked.", 'Sorry Andy, please ignore my last text. Do not drive the Ram until the brake lights are checked.', 'Please stop driving the car.',
      "You shouldn't be driving it.", 'We ask you not to drive it for now.', 'Keep the truck parked until we call.', 'Avoid driving until then.', 'The Macan is fine to drive.', "It's safe to keep driving it.", 'You are okay to drive it until Monday.',
      "Don't drive it to work until we fix the brakes.", 'Please do not drive it for the next few days.', "Don't drive it under any circumstances.", "Please don't drive it with the brake light on.", 'Please park it and do not use it.', "Don't take it on the road until it is fixed.", 'Please stay off the road for now.', 'It is best you not drive it.', 'Please stop using the car.', 'You can safely drive it.', 'The car is safe to drive to the shop.']],
    [/REQ-1493/, ['Is the warning light still on?', 'Did the tire pressure warning come back again?', 'Can you send us a photo of the headlight?', 'What kind of noise is it?', "How's the steering?", 'Let us know if the warning comes back.', "What's wrong with the car?"]]
  ];
  for (const [why, list] of held) for (const body of list) assert.match((await go(body)) ?? 'sent', why, body);
  const fine = ["Please don't drive over the 200 km a day limit.", "Please don't drive it off road or out of Canada.", "Don't let anyone else drive it.", 'Never drive without your licence.', 'It is fine to drive to Ottawa.', 'You are okay to drive it to Quebec.',
    'Do you still want winter tires?', 'Let us know if you have any questions.', 'Please send a photo of your licence.', "What's wrong with the payment link is fixed.", 'We fix the headlight today. What time can you come by?',
    'Is the Jetta still the one you want?', 'Parking is included. Drive safely!', 'You can keep it until Monday at 5 pm.',
    'Please send photos of the dashboard showing the km and fuel at pickup.', 'Take a photo of the fuel light and odometer when you return it.', 'Please send pictures of all four tires at pickup.', "Please don't drive away until the pickup photos are done.",
    'Never drive on Highway 407 unless you have a transponder.', 'Please keep the car parked in a safe place overnight.', 'You are good to drive once the agreement is signed.', "Don't drive it to the US.", 'Please park it and lock the doors.', 'It is best you drive it once before the trip.', "Please don't drive it for Uber."];
  for (const body of fine) assert.equal(await go(body), null, body);
  assert.equal(await go("Jamal, don't drive the Ram. Is the brake light still on?", { staff: true }), null, 'our own staff are asked');
});

test('REQ-1472: a message to a customer comes from an agent; another key says why it was not one', async () => {
  const { agentFirst } = await import('./promises.ts');
  const is = (v: boolean) => async () => v;
  for (const tool of ['send_text', 'reply_message']) {
    assert.match((await agentFirst(tool, { body: 'Hi' }, is(false), is(false)))!, /REQ-1472.*Agent desk/);
    assert.match((await agentFirst(tool, { body: 'Hi', why_not_agent: 'because' }, is(false), is(false)))!, /REQ-1472/);
    assert.equal(await agentFirst(tool, { body: 'Hi', why_not_agent: 'AG-6908 was refused: over 300 characters' }, is(false), is(false)), null);
    assert.equal(await agentFirst(tool, { body: 'Hi' }, is(false), is(true)), null, 'an agent');
    assert.equal(await agentFirst(tool, { body: 'Hi' }, is(true), is(false)), null, 'our own staff');
    const t = TOOLS.find((x) => x.name === tool)!;
    assert.ok('why_not_agent' in (t.inputSchema.properties as object), `${tool} takes it`);
  }
  assert.equal(await agentFirst('send_offer', { message: 'Hi' }, is(false), is(false)), null);
  assert.match(readFileSync(new URL('../../app/api/mcp/route.ts', import.meta.url), 'utf8'), /\?\? await agentFirst\(/, 'the connector asks it');
});

test('REQ-1475: every extension the database offers can be taken (2 days was offered and refused)', async () => {
  const { EXTEND_OPTIONS } = await import('../mobile-api/renter-views.ts');
  const dir = new URL('../../../../supabase/migrations/', import.meta.url);
  const check = readdirSync(dir).sort().map((f) => readFileSync(new URL(f, dir), 'utf8').match(/add constraint booking_extensions_option_code_check check \(option_code in \(([^)]*)\)/)?.[1]).filter(Boolean).at(-1)!;
  assert.deepEqual([...EXTEND_OPTIONS], check.match(/\w+/g));
  assert.match(readFileSync(new URL('../../server/actions/portal.ts', import.meta.url), 'utf8'), /EXTEND_OPTIONS as readonly string\[\]\)\.includes\(option\)/);
});

test('REQ-1478: while the car is still out no message confirms a pickup, and the news that it is not back may go at once', async () => {
  const { plainHeld } = await import('./promises.ts');
  const min = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const ours = (m: number, body: string) => ({ dir: 'out', channel: 'sms', at: min(m), body });
  const go = (body: string, o = {}) => plainHeld('send_text', { body }, async () => ({ places: ['1571 The Queensway, Unit D, Toronto, ON M8Z 1T8'], by: 'sms', owner: false, items: [], ...o }), async () => true);
  const out = { cars_out: ['CC-2'] };
  // the three answers of Dec 28
  for (const body of ['Yes, your Sonata is still booked for 10:30 am today.', 'We cannot move it earlier, your pickup is at 10:30 am.', 'Moosa meets you at 10:30.', 'Yes, 10:30 works.']) {
    assert.match((await go(body, out)) ?? 'sent', /is not back/, body);
    assert.equal(await go(body), null, 'the car is here');
  }
  const news = "Sorry Sam, the Sonata isn't back yet, so 10:30 am may move. Your booking is safe.";
  assert.equal(await go(news, { ...out, items: [ours(10, 'Yes, 10:30 am.'), ours(5, 'Pickup is at 10:30 am.')] }), null, 'our own wrong answer is put right at once');
  assert.equal(await go('The Sonata is here now. Come at 11:30 am.', { items: [ours(10, news)] }), null, 'the next news may go at once');
  assert.match((await go('Are you on your way?', { items: [ours(10, 'The Sonata is here now. Come at 11:30 am.')] }))!, /Send nothing now/, 'then it is their turn');
  assert.match((await go(news, { ...out, items: [ours(50, news), ours(40, news), ours(30, news)] }))!, /twice today/);
  const portal = (m: number) => ({ ...ours(m, news), channel: 'portal' });
  assert.equal(await go(news, { ...out, items: [ours(90, 'Your car is booked.'), portal(30)] }), null, 'REQ-1524: told in the portal only, so the text goes, once');
  assert.match((await go(news, { ...out, items: [portal(30), ours(20, news)] }))!, /twice today/);
  // the renter who has the car is asked when it comes back, once in three hours
  const ask = 'Could you bring the Sonata back before 10:30 am, and what time can you be here?';
  assert.equal(await go(ask, { holds_next: true, items: [ours(700, 'What time can you bring it back?'), ours(20, 'Your booking is on.')] }), null);
  assert.ok(await go(ask, { holds_next: true, items: [ours(100, 'What time can you bring it back?'), ours(20, 'Hello there.')] }));
  assert.ok(await go(ask, { items: [ours(20, 'Hello there.')] }), 'only when somebody waits for the car');
});

test('REQ-1469: money is chased once a day, unless the amount is new or they have written since', async () => {
  const { chasedToday } = await import('./plain-words.mjs');
  const now = Date.parse('2026-12-01T15:00:00Z'), at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const sent = { dir: 'out', channel: 'email', at: at(3), body: 'Your balance of $400.00 is due today.' };
  assert.match(chasedToday('Reminder: $400 is still owing.', [sent], now)!, /once a day|One money reminder a day/);
  assert.equal(chasedToday('Reminder: $450 is now owing.', [sent], now), null, 'a new amount may go');
  assert.equal(chasedToday('Reminder: $400 is still owing.', [sent, { dir: 'in', at: at(1), body: 'which booking?' }], now), null, 'they wrote since');
  assert.equal(chasedToday('Reminder: $400 is still owing.', [{ ...sent, at: at(25) }], now), null, 'a day later');
  assert.equal(chasedToday('Your total is $400. See you at 3 pm.', [sent], now), null, 'not a chase');
  assert.equal(chasedToday('We got your $400, nothing is owing.', [sent], now), null, 'a receipt');
  const { plainHeld } = await import('./promises.ts');
  const chased = await plainHeld('send_text', { body: 'Your $400 balance is due.' },
    async () => ({ places: [], by: 'sms', owner: false, items: [], emails: [{ dir: 'out', channel: 'email', at: new Date().toISOString(), body: 'Balance $400 is due.' }] }), async () => true);
  assert.match(chased!, /One money reminder a day/, 'an email already asked');
});

test('REQ-1550: a message never says "free", in any sense', () => {
  for (const s of ['The Civic is free on Saturday.', 'Which cars are free for your dates?', 'Both are free', 'Delivery is free.', 'Tolls are free on that road', 'You have a free rental day.', 'Feel free to call.']) assert.match(plainWords(s) ?? '', /REQ-1550/, s);
  for (const s of ['The Civic is available on Saturday.', 'Delivery is included, at no charge.', 'See carmacars.ca/free-delivery']) assert.doesNotMatch(plainWords(s) ?? '', /REQ-1550/, s);
  // the website chat rewords its own answer, so it does not fall back to a person
  const ctx = { allowedCents: new Set<number>(), allowedPercents: new Set<number>(), neverSay: [] };
  for (const s of ['Cancellation is free up to 24 hours before pickup.', 'Call our toll-free line.', 'Feel free to ask about free delivery.']) assert.equal(checkReply(s, ctx).ok, true, s);
});
