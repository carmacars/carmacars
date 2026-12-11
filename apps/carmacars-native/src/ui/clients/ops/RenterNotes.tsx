// Mirrors web/src/features/caller/RenterNotes.tsx#RenterNotesLoader. The note list itself is leads/RenterNotes.tsx (one
// build, REQ-791); this only reads the notes on demand for a renter's Texts and calls thread.
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { RenterNotes } from '../leads/RenterNotes';
import { type NotesRead } from './_web';
import { Bold, useOps } from './_kit';

/** The notes read on demand (the Texts and calls thread of a renter): nothing is shown when the person may not read them. */
export function RenterNotesLoaderView({ renterId }: { renterId: string }) {
  const { phoneRead } = useOps();
  const [data, setData] = useState<NotesRead | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    phoneRead<NotesRead>('renter_notes', { renter_id: renterId }).then((d) => { if (live) setData(d); }).catch(() => { /* not theirs to read */ });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renterId, n]);
  if (!data) return null;
  return (
    <View testID="thread-notes" style={{ marginTop: space.md }}>
      <Text style={type.small}><Bold>Notes</Bold></Text>
      <RenterNotes p={{ renterId, initial: data.notes, canRemove: data.can_remove, compact: true }} ctx={{ open: () => undefined, reload: () => setN((x) => x + 1), path: '' }} />
    </View>
  );
}

export const RenterNotesLoader: ClientComp<{ renterId: string }> = ({ p }) => <RenterNotesLoaderView renterId={p.renterId} />;
