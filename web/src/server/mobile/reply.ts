// The mobile API's answer helpers, shared by routes.ts and each slice's handlers-*.ts (REQ-844).
export const SR = { role: 'service_role' as const };
export const ok = <T>(data: T) => ({ ok: true as const, data });
export const fail = (code: string, message: string, status?: number) => ({ ok: false as const, code, message, ...(status ? { status } : {}) });
export const asUser = (id: string) => ({ userId: id, role: 'authenticated' as const });
