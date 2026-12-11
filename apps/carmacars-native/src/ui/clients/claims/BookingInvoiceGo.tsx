// Mirrors web/src/features/finance/BookingInvoiceGo.tsx: open one booking's invoice by its number.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Field } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Why } from './_ui';

export const BookingInvoiceGo: ClientComp<{ bookingBase: string }> = ({ p, ctx }) => {
  const [n, setN] = useState('');
  const go = () => { const v = n.trim().toUpperCase(); if (v) ctx.open(`${p.bookingBase}/${encodeURIComponent(v)}`); };
  return (
    <View accessibilityLabel="Open a booking invoice">
      <Field label="Booking number" value={n} onChangeText={setN} placeholder="Booking number, e.g. CC-10819" autoCapitalize="characters" returnKeyType="go" onSubmitEditing={go} testID="invoice-booking-number" />
      <Button label="Open booking invoice" disabled={!n.trim()} onPress={go} testID="invoice-booking-open" />
      <Why why={!n.trim() && 'Type the booking number first.'} />
    </View>
  );
};
