import 'server-only';

// REQ-842: the portal buttons whose website handler is a server action of its own (not opsAct, adminAct, adminSaveRow,
// adminPreview or opsRead). One line per action: the name the app sends and the call to the website's own action with
// the fields it sends. No rule and no check here: the action and the database hold them.
type Fn = (p: Record<string, unknown>) => Promise<unknown>;

export const PORTAL_FNS: Record<string, Fn> = {};
