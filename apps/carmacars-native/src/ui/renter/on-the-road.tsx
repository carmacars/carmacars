import { sentence } from '@/logic/words';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { getFlag, locate, setFlag } from '@/native';
import { clock } from '@/logic/format';
import { mapsTo, parkedOf, type Parked } from '@/logic/trip';
import { color, space } from '@/theme';
import { Button, Row, Small } from '@/ui/kit';
import { useGo } from '@/ui/renter/parts';

/** REQ-1322: while the renter has the car: the way to the return place, and where they parked. The spot stays on this phone
 *  only (never sent), one per trip. */
export function OnTheRoad({ number, back }: { number: string; /** the return place on the map */ back: string | null }) {
  const go = useGo();
  const KEY = `parked.${number}`;
  const [at, setAt] = useState<Parked | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let live = true; void getFlag(KEY).then((x) => { if (live) setAt(parkedOf(x)); }); return () => { live = false; }; }, [KEY]);
  const park = async () => {
    setBusy(true); setErr(null);
    const f = await locate();
    setBusy(false);
    if (!f) { setErr('The phone could not say where you are. Turn on Location for CarmaCars, then try again.'); return; }
    const p = { lat: f.lat, lng: f.lng, at: new Date().toISOString() };
    setAt(p); void setFlag(KEY, JSON.stringify(p));
  };
  return (
    <View testID="on-the-road" style={{ marginBottom: space.md }}>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {back ? <Button label="Directions to the return" variant="outline" size="sm" flat onPress={() => go(back)} testID="directions-return" /> : null}
        {at ? <Button label="Walk to my car" size="sm" flat onPress={() => go(mapsTo(at, Platform.OS === 'ios'))} testID="parked-go" /> : null}
        <Button label={at ? 'Parked somewhere new' : 'Save where I parked'} variant="outline" size="sm" flat busy={busy} onPress={() => void park()} testID="parked-save" />
      </Row>
      {at ? <Small>Spot saved at {sentence(clock(at.at))} Only this phone knows it.</Small> : null}
      {err ? <Small accessibilityLiveRegion="assertive" style={{ color: color.red }}>{err}</Small> : null}
    </View>
  );
}
