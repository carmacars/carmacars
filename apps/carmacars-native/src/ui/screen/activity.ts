// REQ-844: a real interaction anywhere on a portal page (a touch, the keyboard opening). The page host reports it; the
// inactivity tracker (ActivityBeat) listens. The fact only, never what was touched.
const subs = new Set<() => void>();
export const activity = {
  bump() { for (const f of subs) f(); },
  on(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
};
