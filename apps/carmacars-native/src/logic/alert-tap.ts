// The page of a tapped alert (REQ-1529). expo-notifications gives an iPhone alert sent through Firebase an EMPTY content.data: it
// reads only userInfo.body, and Firebase puts our values beside it. They are in the trigger's payload, so both places are read.
// Before this, Open and Reply on an iPhone did nothing, and "Remind me in an hour" made an alert with no page.
type Values = Record<string, unknown>;
interface Request { content: { data?: unknown }; trigger?: unknown }
const KEYS = ['url', 'tag', 'code'] as const;
const values = (v: unknown): Values => (v && typeof v === 'object' ? (v as Values) : {});

/** url, tag and code of the alert, wherever this phone's system put them. */
export function alertData(r: Request): Record<string, string> {
  const payload = values(values(r.trigger).payload); // iPhone; Android's is trigger.remoteMessage.data
  const places = [values(r.content.data), values(payload.body), payload, values(values(values(r.trigger).remoteMessage).data)];
  const out: Record<string, string> = {};
  for (const k of KEYS) { const v = places.map((p) => p[k]).find((x) => typeof x === 'string' && x !== ''); if (typeof v === 'string') out[k] = v; }
  return out;
}
export const alertUrl = (r: Request): string | null => alertData(r).url ?? null;
