import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { type } from '@/theme';
import { Field, Notice } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { carChangePayload, carLabel, previewLine, typedRental, type CarOptions, type CarPreview, type PriceChoice } from './pure';
import { Btn, Msg, Radios, refusal, Sheet, Small, useMoneyAct, useRun, type MsgState } from './parts';
import { CarPick } from '../common/car-pick';

// REQ-842: web/src/features/booking-page/CarChange.tsx#CarChange: change the car before pickup, keep the same price or adjust
// it; the preview is the database's own result of the change, rolled back (car_change_preview).
interface Props { booking: string; refresh: string[] }
export const CarChange: ClientComp<Props> = ({ p, ctx }) => <Change {...p} ctx={ctx} />;

function Change({ booking, ctx }: Props & { ctx: ClientCtx }) {
  const { fn, offers } = useMoneyAct();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<{ vehicle: string; price: PriceChoice; rental: string; reason: string }>({ vehicle: '', price: 'keep', rental: '', reason: '' });
  const [preview, setPreview] = useState<{ key: string; data: CarPreview } | null>(null);
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, run] = useRun();
  // REQ-1053: the cars and their prices are read when the form opens, not with the page
  const [cars, setCars] = useState<CarOptions['cars'] | null>(null);
  useEffect(() => {
    if (!open || cars) return;
    let live = true;
    void fn<CarOptions>('money.offersRead', { what: 'car_change_options', p: { booking } }).then((r) => {
      if (!live) return;
      if (r.ok) setCars(r.data.cars); else setMsg({ ok: false, text: refusal(r) });
    });
    return () => { live = false; };
  }, [open, cars, booking]); // eslint-disable-line react-hooks/exhaustive-deps
  const badRental = f.price === 'adjust' && Number.isNaN(typedRental(f.rental) ?? 0);
  const ask = open && f.vehicle && !badRental ? JSON.stringify(carChangePayload({ booking, ...f, reason: 'Preview' })) : null;
  const shown = ask && preview?.key === ask ? preview.data : null;
  useEffect(() => {
    if (!ask) return;
    let live = true;
    const t = setTimeout(async () => {
      const r = await fn<CarPreview>('money.offersRead', { what: 'car_change_preview', p: JSON.parse(ask) as Record<string, unknown> });
      if (live && r.ok) setPreview({ key: ask, data: r.data });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [ask]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => run(async () => {
    setMsg(null);
    if (!f.vehicle) { setMsg({ ok: false, text: 'Choose the car.' }); return; }
    if (f.reason.trim().length < 3) { setMsg({ ok: false, text: 'Say why the car changes (the history keeps it).' }); return; }
    if (badRental) { setMsg({ ok: false, text: 'Type the rental charge as an amount, or leave it empty for the new car\'s rate sheet.' }); return; }
    const r = await offers<{ total_cents: number; old_total_cents: number }>('car_change', carChangePayload({ booking, ...f }));
    if (!r.ok) { setMsg({ ok: false, text: refusal(r) }); return; }
    setMsg({ ok: true, text: f.price === 'keep' ? 'Car changed at the same price. The renter gets one email.' : 'Car changed at the new price. The renter gets one email.' });
    setOpen(false); setF({ vehicle: '', price: 'keep', rental: '', reason: '' }); ctx.reload();
  });

  return (
    <View>
      <Btn kind="ghost" label="Change the car" onPress={() => { setMsg(null); setOpen(true); }} testID="car-change" />
      {msg?.ok ? <Text accessibilityLiveRegion="polite" style={type.small} testID="car-change-done">{msg.text}</Text> : null}
      <Sheet open={open} onClose={() => setOpen(false)} title="Change the car before pickup" testID="car-change-form">
        <CarPick label="The new car (available for these dates)" value={f.vehicle} onChange={(v) => setF((s) => ({ ...s, vehicle: v }))} testID="car-change-vehicle"
          placeholder={!cars ? 'Finding the available cars' : cars.length ? 'Choose the car' : 'No other car is available for these dates'} disabled={!cars?.length} options={(cars ?? []).map((v) => [v.vehicle_id, carLabel(v)] as [string, string])} />
        <Radios label="The price" value={f.price} onChange={(v) => setF((s) => ({ ...s, price: v as PriceChoice }))} testID="car-change"
          options={[['keep', 'Keep the same price (rental, fees and total as booked)'], ['adjust', 'Adjust the price']]} />
        {f.price === 'adjust' ? <Field label="Rental charge for the whole trip, before fees and tax ($)" keyboardType="decimal-pad" value={f.rental} onChangeText={(v) => setF((s) => ({ ...s, rental: v }))}
          help="Empty: the new car's rate sheet." testID="car-change-rental" /> : null}
        <Field label="Why the car changes" value={f.reason} onChangeText={(v) => setF((s) => ({ ...s, reason: v }))} testID="car-change-reason" />
        {shown ? <View testID="car-change-preview"><Notice tone="info">{previewLine(shown, f.price)}</Notice></View> : null}
        <Small muted>An offer is sent again. A confirmed booking gets one email to the renter with the change, and the history and the audit log keep it.</Small>
        <Btn label={pending ? 'Saving' : 'Change the car'} disabled={pending} busy={pending} onPress={save} testID="car-change-save" />
        <Btn kind="quiet" label="Cancel" onPress={() => setOpen(false)} />
        {msg && !msg.ok ? <View testID="car-change-msg"><Msg msg={msg} /></View> : null}
      </Sheet>
    </View>
  );
}
