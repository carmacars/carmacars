// REQ-910 (Dec 12): every partner site run was written to the error log as an error named "ok", so the log grew by one
// row per site per tick with nothing wrong. Only a run with something to explain is logged now: photos that failed or
// cars that matched more than one listing. Pure (shopify.test.ts).
export interface SiteRun { added: number; copied: number; failed: number; ambiguous: number; done: boolean }
// REQ-1059: ambiguous cars are an Admin To do (server_partner_site_ambiguous), not a server error
export const runNeedsLog = (r: SiteRun) => r.failed > 0;
