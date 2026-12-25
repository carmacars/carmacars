// API access (release 28, B3): the tool list, the scopes and the secrets.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADMIN_TOOLS, CLAIM_TOOLS, CONNECTOR_URL, OPS_TOOLS, PHOTO_TOOLS, SCOPES, AIRWALLEX_TOOLS, PAY_LINK_TOOLS, LICENCE_TOOLS, TOOLS, WRITABLE, bearer, newSecret, parseScopes, pkceChallenge, secretPrefix, sha256Hex, toolsFor, SUPPLIER_QUOTE_TOOLS, FIELD_JOB_TOOLS, claimFileKind } from './tools.ts';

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
const SQL = readFileSync(new URL('../../../../supabase/migrations/0732_connector_admin_actions.sql', import.meta.url), 'utf8')
  + readFileSync(new URL('../../../../supabase/migrations/0810_r34o_book_now_connector.sql', import.meta.url), 'utf8')
  + readFileSync(new URL('../../../../supabase/migrations/5501_req709_staff_rename.sql', import.meta.url), 'utf8')
  // REQ-579 (5531): revive_booking
  + readFileSync(new URL('../../../../supabase/migrations/5531_req579_booking_revive.sql', import.meta.url), 'utf8')
  // REQ-800 (5732): allow_booking_overlap
  + readFileSync(new URL('../../../../supabase/migrations/5732_req800_overlap_override.sql', import.meta.url), 'utf8')
  // REQ-860 (6371): correct_handover_time, create_claim
  + readFileSync(new URL('../../../../supabase/migrations/6371_req860_time_fix_claim_create.sql', import.meta.url), 'utf8')
  // REQ-1219 (7630): correct_readings
  + readFileSync(new URL('../../../../supabase/migrations/7630_req1219_readings_after_the_return.sql', import.meta.url), 'utf8')
  // REQ-863 (6372): change_signin_email
  + readFileSync(new URL('../../../../supabase/migrations/6372_req863_owner_signin_email.sql', import.meta.url), 'utf8')
  // REQ-1027 (6548): update_lead
  + readFileSync(new URL('../../../../supabase/migrations/6548_req1027_update_lead_connector.sql', import.meta.url), 'utf8')
  // REQ-1052 (6601): photo_resort
  + readFileSync(new URL('../../../../supabase/migrations/6601_req1052_photo_resort_connector.sql', import.meta.url), 'utf8')
  // REQ-1388 (7749): photo_hide, photo_move
  + readFileSync(new URL('../../../../supabase/migrations/7749_req1388_photo_hide_move.sql', import.meta.url), 'utf8')
  // REQ-1023 (6541, 6613): the combined-invoice tools and set_owner_payout_choice
  + readFileSync(new URL('../../../../supabase/migrations/6541_req1023_combined_invoice_connector.sql', import.meta.url), 'utf8')
  + readFileSync(new URL('../../../../supabase/migrations/6613_req1056_owner_payout_invoice_choice.sql', import.meta.url), 'utf8')
  // REQ-1043 (6575): void_payment, move_deposit, apply_credit
  + readFileSync(new URL('../../../../supabase/migrations/6575_req1043_back_entry_blockers.sql', import.meta.url), 'utf8')
  // REQ-1067 (6644): tie_toll
  + readFileSync(new URL('../../../../supabase/migrations/6644_req1067_toll_tie.sql', import.meta.url), 'utf8')
  // REQ-1117 (6706): undo_return
  + readFileSync(new URL('../../../../supabase/migrations/6706_req1117_undo_return.sql', import.meta.url), 'utf8')
  // REQ-1227 (7335): reopen_offer
  + readFileSync(new URL('../../../../supabase/migrations/7335_req1227_reopen_offer_connector.sql', import.meta.url), 'utf8')
  // REQ-1289 (7422): decline_request
  + readFileSync(new URL('../../../../supabase/migrations/7422_req1289_request_to_offer.sql', import.meta.url), 'utf8')
  // REQ-1379 (7676): email_staff
  + readFileSync(new URL('../../../../supabase/migrations/7676_req1379_email_staff.sql', import.meta.url), 'utf8');

test('every Admin write is two-step: confirm and preview_id in its input, and the database knows it', () => {
  const inDb = [...SQL.matchAll(/when '([a-z_]+)'\s+then '\{"call"/g)].map((m) => m[1]).sort();
  const writes = ADMIN_TOOLS.filter((t) => !t.readOnly);
  assert.deepEqual(writes.map((t) => t.name).sort(), inDb);
  for (const t of writes) {
    const props = (t.inputSchema as { properties: Record<string, unknown> }).properties;
    assert.ok(props.confirm && props.preview_id, t.name);
    assert.equal(t.scope, 'admin:write', t.name);
    assert.match(t.description, /preview/, t.name);
  }
});

test('the Admin reads are the database\'s, read only, admin:read', () => {
  const m = /api_admin_reads\(\) returns text\[\]\s+language sql immutable as \$\$ select array\[([^\]]+)\]/.exec(SQL);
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
const SQL1156 = readFileSync(new URL('../../../../supabase/migrations/1156_r35g_connector_admin_ops.sql', import.meta.url), 'utf8');
test('1156: the operations tools are the database\'s: lists page and hide test records, writes are two-step, money out is prepared only', () => {
  const arr = (fn: string) => /select array\[([^\]]+)\]/.exec(SQL1156.slice(SQL1156.indexOf(`function app.${fn}()`)))![1]!.split(',').map((x) => x.trim().replace(/'/g, ''));
  const lists = arr('api_list_tools');
  const reads = [...lists.filter((n) => !['list_bookings', 'list_requests', 'list_owners', 'list_cars', 'list_applicants', 'list_staff'].includes(n)), ...arr('api_one_reads')].sort();
  assert.deepEqual(OPS_TOOLS.filter((t) => t.readOnly).map((t) => t.name).sort(), reads);
  const writes = [...[...SQL1156.matchAll(/when '([a-z_]+)'\s+then '\{"call"/g)].map((m) => m[1]!), 'prepare_money_action', 'upload_booking_photo'].sort();
  assert.deepEqual(OPS_TOOLS.filter((t) => !t.readOnly).map((t) => t.name).sort(), writes);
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
const SQL1873 = readFileSync(new URL('../../../../supabase/migrations/1873_r35gaps4_connector_claim_files.sql', import.meta.url), 'utf8');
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
const SQL2896 = readFileSync(new URL('../../../../supabase/migrations/2896_r47b_connector_photo_standard.sql', import.meta.url), 'utf8');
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

const SQL6770 = readFileSync(new URL('../../../../supabase/migrations/6770_req1140_lines_paid_one_balance.sql', import.meta.url), 'utf8');
const SQL2923 = readFileSync(new URL('../../../../supabase/migrations/2923_r48_pay_link_sweep.sql', import.meta.url), 'utf8');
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

const SQL3013 = readFileSync(new URL('../../../../supabase/migrations/3013_r48_connector_licence_let_go.sql', import.meta.url), 'utf8');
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
const SQL3610 = readFileSync(new URL('../../../../supabase/migrations/3610_r49et_etransfer_reports.sql', import.meta.url), 'utf8');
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
const SQL3800 = readFileSync(new URL('../../../../supabase/migrations/3800_r50ow_sign_first.sql', import.meta.url), 'utf8');
const SQL3810 = readFileSync(new URL('../../../../supabase/migrations/3810_r50ow_owner_fixes.sql', import.meta.url), 'utf8');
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
const SQL4500 = readFileSync(new URL('../../../../supabase/migrations/4500_r50_townhall_connector.sql', import.meta.url), 'utf8');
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
const SQL4701 = readFileSync(new URL('../../../../supabase/migrations/4701_r50_site_errors.sql', import.meta.url), 'utf8');
test('r50: site_errors, site_health and search_console_issues are read only (admin:read) and run in the database', async () => {
  const { ERROR_TOOLS } = await import('./tools.ts');
  assert.deepEqual(ERROR_TOOLS.map((t) => t.name), ['site_errors', 'site_health', 'search_console_issues']);
  for (const t of ERROR_TOOLS) { assert.ok(t.readOnly && t.scope === 'admin:read', t.name); assert.ok(TOOLS.includes(t), t.name); assert.ok(toolsFor(['admin:read']).includes(t), t.name); }
  assert.match(SQL4701, /app\.api_call_pre4701\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL4701, /app\.redact_text/);
});

// R51 (5211, REQ-140): visitors by week, read only
const SQL5211 = readFileSync(new URL('../../../../supabase/migrations/5211_r51_visitor_weeks.sql', import.meta.url), 'utf8');
test('R51: visitor_weeks is read only (admin:read) and runs in the database', async () => {
  const { VISITOR_TOOLS } = await import('./tools.ts');
  assert.deepEqual(VISITOR_TOOLS.map((t) => t.name), ['visitor_weeks', 'visitor_active_users']);
  for (const t of VISITOR_TOOLS) { assert.ok(t.readOnly && t.scope === 'admin:read', t.name); assert.ok(TOOLS.includes(t), t.name); assert.ok(toolsFor(['admin:read']).includes(t), t.name); }
  assert.match(SQL5211, /app\.api_call_pre5211\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5211, /exclude_reason is null/);
});

// REQ-162 (5830): monthly active users, read only, in the database
const SQL5830 = readFileSync(new URL('../../../../supabase/migrations/5830_req162_active_users.sql', import.meta.url), 'utf8');
test('REQ-162: visitor_active_users is Admin only through the connector and counts one set of browsers', () => {
  assert.match(SQL5830, /app\.api_call_pre5830\(p_hash, p_tool, p_args, p_client\); end if;/);
  assert.match(SQL5830, /count\(distinct s\.visitor_id\)/);
  assert.match(SQL5830, /if not app\.user_is_admin\(k\.user_id\)/);
  assert.ok(!/sum\(/.test(SQL5830), 'not a sum of weeks');
});

// r50 (4800): self-healing, read only
const SQL4800 = readFileSync(new URL('../../../../supabase/migrations/4800_r50_self_heal.sql', import.meta.url), 'utf8');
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
const SQL5060 = readFileSync(new URL('../../../../supabase/migrations/5060_r50_company_documents.sql', import.meta.url), 'utf8');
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
  const sql = readFileSync(new URL('../../../../supabase/migrations/5112_r50h2_connector_set_setting.sql', import.meta.url), 'utf8');
  assert.equal(t.scope, 'admin:write');
  const schema = t.inputSchema as { properties: Record<string, unknown>; required: string[] };
  assert.ok(schema.properties.confirm && schema.properties.preview_id && schema.required.includes('key') && schema.required.includes('value'));
  assert.match(sql, /p_tool <> 'set_setting'/);
  assert.match(sql, /cc_pay_/);
});

// r50 hotfix2 (5115): the rentals that start before payment, and the coverage on a started booking
test('5115: add_rental, change_coverage, confirm_pay_later and start_rental_pay_later are two-step door actions', async () => {
  const { RENTAL_TOOLS } = await import('./tools.ts');
  const sql = readFileSync(new URL('../../../../supabase/migrations/5115_r50h2_connector_rentals.sql', import.meta.url), 'utf8');
  for (const [n, door] of [['add_rental', 'manual_rental_create'], ['change_coverage', 'protection_change'], ['confirm_pay_later', 'booking_pay_later'], ['start_rental_pay_later', 'booking_start_pay_later']]) {
    const t = TOOLS.find((x) => x.name === n)!;
    assert.ok(t && RENTAL_TOOLS.includes(t) && t.scope === 'admin:write' && !t.readOnly, n);
    const schema = t.inputSchema as { properties: Record<string, unknown> };
    assert.ok(schema.properties.confirm && schema.properties.preview_id, n);
    assert.match(sql, new RegExp(`when '${n}'\\s+then '\\{"call":"(ops|admin)_do","name":"${door}"`), n);
  }
});

// r50 hotfix 2 (5160): the searches, read only
const SQL5160 = readFileSync(new URL('../../../../supabase/migrations/5160_r50h2_search_console.sql', import.meta.url), 'utf8');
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
const SQL5245 = readFileSync(new URL('../../../../supabase/migrations/5245_r50h2_update_renter.sql', import.meta.url), 'utf8');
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
const SQL5620 = readFileSync(new URL('../../../../supabase/migrations/5620_req733_owner_sign_override.sql', import.meta.url), 'utf8');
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
const SQL5575 = readFileSync(new URL('../../../../supabase/migrations/5575_req575_waive_deposit_any_time.sql', import.meta.url), 'utf8');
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

const SQL5576 = readFileSync(new URL('../../../../supabase/migrations/5576_req575_waive_deposit_staff_ask.sql', import.meta.url), 'utf8');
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
  const sql = readFileSync(new URL('../../../../supabase/migrations/7042_req523_connector_send_text.sql', import.meta.url), 'utf8');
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
  const sql = readFileSync(new URL('../../../../supabase/migrations/7293_req1217_agents_proactive_replies.sql', import.meta.url), 'utf8');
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
  const sql = readFileSync(new URL('../../../../supabase/migrations/7555_req1340_supplier_quotes.sql', import.meta.url), 'utf8');
  for (const t of SUPPLIER_QUOTE_TOOLS) {
    assert.ok(TOOLS.includes(t) && sql.includes(`'${t.name}'`), t.name);
    const props = Object.keys(t.inputSchema.properties as object);
    assert.ok(!props.some((k) => /verif|confirmed/.test(k)), t.name);
    assert.equal(props.includes('preview_id'), !t.readOnly, t.name);
  }
});

// REQ-1348 (7553): cancel and unassign a field job
test('7553: the field job fixes are the database\'s, two-step, and a cancel needs its reason', () => {
  const sql = readFileSync(new URL('../../../../supabase/migrations/7553_req1348_field_job_connector.sql', import.meta.url), 'utf8');
  const inDb = [...sql.matchAll(/when '([a-z_]+)' then '\{"call"/g)].map((m) => m[1]).sort();
  assert.deepEqual(FIELD_JOB_TOOLS.map((t) => t.name).sort(), inDb);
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
