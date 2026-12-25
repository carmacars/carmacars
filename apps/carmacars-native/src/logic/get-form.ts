import type { SNode } from '../shared';

// REQ-1039: the values of a site page's filter form in the app (its GET form), from the page's own fields to the address it
// opens. Several boxes of one name (the ways to pay on Payments) are each on or off by themselves and each ticked one is
// sent; before Dec 23 ticking one ticked them all.
export const tickKey = (name: string, value: unknown): string => `${name}\n${String(value ?? 'on')}`;

const text = (k: SNode): string => (k.t === 'text' ? k.v : (k.kids ?? []).map(text).join(''));
function firstOption(k: SNode): string | null {
  if (k.t !== 'el') return null;
  if (k.tag === 'option') return String(k.a?.value ?? text(k));
  for (const c of k.kids) { const v = firstOption(c); if (v !== null) return v; }
  return null;
}

/** The form as the page drew it: field name (a box: its name and value) to value. */
export function formStart(form: SNode): Record<string, string> {
  const v: Record<string, string> = {};
  const visit = (k: SNode): void => {
    if (k.t !== 'el') return;
    const name = k.a?.name; const type = k.a?.type;
    if (typeof name === 'string' && ['input', 'select', 'textarea'].includes(k.tag)) {
      if (type !== 'checkbox' && type !== 'radio') v[name] = String(k.a?.value ?? (k.tag === 'select' ? firstOption(k) ?? '' : ''));
      else if (k.a?.checked) v[type === 'checkbox' ? tickKey(name, k.a.value) : name] = String(k.a.value ?? 'on');
    }
    k.kids.forEach(visit);
  };
  visit(form);
  return v;
}

/** One field's new value. The same value gives the same form back: a date field tells the form its value each time the form
 *  is drawn, and a form that was new each time drew itself without end (Find a car stood still, Dec 25). */
export const withValue = (values: Record<string, string>, k: string, v: string): Record<string, string> => (values[k] === v ? values : { ...values, [k]: v });
/** The query the form opens; an empty field is left out. */
export const formQuery = (values: Record<string, string>): string => Object.entries(values).filter(([, v]) => v !== '')
  .map(([k, v]) => `${encodeURIComponent(k.split('\n')[0]!)}=${encodeURIComponent(v)}`).join('&');
