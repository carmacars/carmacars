import { useEffect } from 'react';
import { useNavigation } from 'expo-router';

interface Nav { getParent?: () => Nav | undefined; setOptions: (o: object) => void }
/** REQ-1438: from iOS 26 a sideways swipe anywhere on a page goes back, so a finger that signed, dragged or rubbed sideways
 *  left the page and lost the signature. A page that holds such a part goes back with its Back button and a swipe from the edge. */
export function useNoSwipeBack(): void {
  const nav = useNavigation() as unknown as Nav;
  useEffect(() => { for (let n: Nav | undefined = nav; n; n = n.getParent?.()) n.setOptions({ fullScreenGestureEnabled: false }); }, [nav]);
}
