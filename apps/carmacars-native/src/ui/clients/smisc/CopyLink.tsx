import { useState } from 'react';
import { Share } from 'react-native';
import { Button } from '@/ui/kit';
import type { ClientComp } from '../types';

// features/portal/CopyLink.tsx: a small button that copies a link (or a code). The app has no clipboard module yet, so it
// opens the phone's share sheet with the link (its first choice is Copy); once shared or copied the label says so.
export const CopyLink: ClientComp<{ url: string; label: string; done?: string; testId?: string; ariaLabel?: string }> = ({ p }) => {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { const r = await Share.share({ message: p.url }); setDone(r.action !== Share.dismissedAction); } catch { setDone(false); }
  };
  return <Button label={done ? p.done ?? 'Link copied' : p.label} variant="outline" onPress={() => void copy()} testID={p.testId}
    hint={p.ariaLabel} style={{ alignSelf: 'flex-start', minHeight: 48 }} />;
};
