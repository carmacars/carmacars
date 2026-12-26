import { Fragment, useState, type ReactNode } from 'react';
import { TextInput } from 'react-native';
import { SEARCH_OVER, searchHit } from '@/shared';
import { color, radius, space, type } from '@/theme';
import { Small } from '@/ui/kit';

/** REQ-1450: the rows of every drop-down in the app, inside its sheet: more than five choices get a search box above them
 *  (the website's rule, web/src/lib/search-words.ts). `find` gives the words a row is found by; `children` draws it.
 *  `frame` wraps the rows where they are not a plain column (chips). The box clears when the sheet closes. */
export function SearchList<T>({ items, find, children, frame }: { items: ReadonlyArray<T>; find: (item: T) => string; children: (item: T, i: number) => ReactNode; frame?: (rows: ReactNode) => ReactNode }) {
  const [q, setQ] = useState('');
  const long = items.length > SEARCH_OVER;
  const shown = long ? items.filter((x) => searchHit(find(x), q)) : items;
  const rows = shown.map((x, i) => <Fragment key={`${find(x)}|${i}`}>{children(x, i)}</Fragment>);
  return (
    <>
      {long ? <TextInput testID="list-search" accessibilityLabel="Search the list" placeholder="Type to search" placeholderTextColor={color.muted} value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing" returnKeyType="done"
        style={[type.body, { minHeight: 48, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.field, paddingHorizontal: space.md, marginBottom: space.sm, color: color.ink }]} /> : null}
      {frame ? frame(rows) : rows}
      {long && !shown.length ? <Small>{`Nothing matches "${q}".`}</Small> : null}
    </>
  );
}
