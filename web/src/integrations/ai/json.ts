/** The first JSON object in a model's text (it may wrap it in a code fence or a sentence). Shared by the local text, vision and assistant adapters. */
export function jsonIn(text: string): unknown {
  const s = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(s); } catch { /* look for the object inside */ }
  const a = s.indexOf('{');
  if (a < 0) return undefined;
  let depth = 0, inStr = false, esc = false;
  for (let i = a; i < s.length; i++) {
    const ch = s[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) { try { return JSON.parse(s.slice(a, i + 1)); } catch { return undefined; } }
  }
  return undefined;
}

/** Like jsonIn for the vision adapter: an object passes through, anything unreadable is null. */
export function jsonFrom(raw: unknown): unknown {
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw !== 'string') return null;
  const s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch { /* look for the object inside */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } }
  return null;
}
