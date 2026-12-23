// The title bar of a pushed page with no title of its own: the route's last real segment (no index, [param] or (group)),
// dashes as spaces, first letter capital. owner/partner/index -> Partner, never the raw route name. s/ and p/ hold every
// page drawn from the site: no title until the page brings its own (the bar said "S" while a page loaded, Dec 23).
export function routeTitle(name: string): string {
  const part = name.split('/').filter((x) => x && x !== 'index' && !x.startsWith('[') && !x.startsWith('(')).pop() ?? '';
  const words = part.replace(/-/g, ' ');
  return words.length > 1 ? words[0]!.toUpperCase() + words.slice(1) : '';
}
