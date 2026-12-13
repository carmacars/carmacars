// REQ-1071: the General Admin agent never acts without a person. Its writes are previews only; the site refuses a confirm from its key
// as well (migration 6343, app.agent_guard), so this check is the first of two, not the only one.
export const PREVIEW_ONLY_ROLES = ['admin'];
/** Returns the refusal text, or null when the call may go on. `tool` is the full tool name (mcp__carmacars__update_booking). */
export function guardCall(role, tool, input) {
  const t = String(tool ?? '');
  if (PREVIEW_ONLY_ROLES.includes(role)) {
    if (!t.startsWith('mcp__carmacars__')) return 'The General Admin agent uses only the CarmaCars connector: no browser, no messages.';
    if (input && (input.confirm === true || input.confirm === 'true')) return 'The General Admin agent can only preview. Hand the preview back so a person confirms it.';
  }
  return null;
}
