// REQ-1323: the symbol of a page's own header button, by the words the page gives it: Apple's own symbol on an iPhone (sf),
// the app's line icon on Android. No symbol: the words themselves stand in the bar. No imports.
const LOOKS: Array<[RegExp, string, string]> = [
  [/^(add|new|start|log|make|write|invite|record|issue)\b/i, 'plus', 'plus'],
  [/^(send|email)\b/i, 'paperplane', 'mail'],
  [/^(read)\b/i, 'doc.viewfinder', 'camera'],
  [/^(download|import|build)\b/i, 'square.and.arrow.down', 'down'],
  [/^(print)\b/i, 'printer', 'file'],
  [/^(edit|change)\b/i, 'pencil', 'file'],
  [/^(done|publish|approve|save)\b/i, 'checkmark', 'tick'],
  [/^(take the|learn)\b/i, 'graduationcap', 'cap'],
  [/\bmap\b/i, 'map', 'map'],
  [/^(open|see|view)\b/i, 'eye', 'eye'],
  [/calendar|week|extend/i, 'calendar', 'calendar'],
  [/profile|contact|renter/i, 'person', 'user'],
  [/document|agreement|updates/i, 'doc.text', 'file'],
  [/deposit|rate|money/i, 'dollarsign.circle', 'money'],
  [/listing|cars?\b/i, 'car', 'car'],
  [/reminder|setting|interval/i, 'gearshape', 'gear'],
  [/^cancel\b/i, 'xmark.circle', 'close']
];
export function lookOf(label: string): { sf?: string; icon?: string } {
  const hit = LOOKS.find(([re]) => re.test(label.trim()));
  return hit ? { sf: hit[1], icon: hit[2] } : {};
}
