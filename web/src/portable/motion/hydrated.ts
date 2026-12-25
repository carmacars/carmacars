// Is this element React's for good? REQ-542, React #418 seen now and then on Admin and staff booking pages: React puts its
// fiber key on an element as soon as it starts to hydrate it, not when it has finished. A streamed part that then waits (one
// of its scripts is still loading) is compared with the page again from the start, so a total counting up or a placeholder
// put in for a broken photo in between no longer matched the server's page. So the key alone is not enough: the fiber must
// be committed, the rule of React's own getNearestMountedFiber (no fiber without an alternate, up to the first that has
// one, is still marked Placement or Hydrating). noise.test.ts fails when a new React release changes that rule.
type Fiber = { alternate: Fiber | null; return: Fiber | null; flags: number };
const PLACEMENT_OR_HYDRATING = 2 | 4096;

export function hydrated(el: Element): boolean {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  if (!key) return false;
  let f: Fiber | null = (el as unknown as Record<string, Fiber | null>)[key] ?? null;
  for (; f && !f.alternate; f = f.return) if (f.flags & PLACEMENT_OR_HYDRATING) return false;
  return true;
}
