// The title bar of a pushed page with no title of its own: the route's last real segment (no index, [param] or (group)),
// dashes as spaces, first letter capital. owner/partner/index -> Partner, never the raw route name.
export function routeTitle(name: string): string {
  const part = name.split('/').filter((x) => x && x !== 'index' && !x.startsWith('[') && !x.startsWith('(')).pop() ?? '';
  const words = part.replace(/-/g, ' ');
  return words ? words[0]!.toUpperCase() + words.slice(1) : '';
}
