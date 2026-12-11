import { useEffect } from 'react';
import { AppState } from 'react-native';
import type { ClientComp, ClientProps } from '../types';

// web features/va/QueueLive.tsx: new tasks appear without a reload, the queue is read again every 30 seconds while
// the app is in front. (The web also puts the open count in the browser tab's title; a phone screen has no tab title.)
function Live({ ctx }: ClientProps<{ open: number }>) {
  useEffect(() => {
    const t = setInterval(() => { if (AppState.currentState === 'active') ctx.reload(); }, 30_000);
    return () => clearInterval(t);
  }, [ctx]);
  return null;
}
export const QueueLive: ClientComp<{ open: number }> = (props) => <Live {...props} />;
