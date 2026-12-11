import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Msg, PhotoPick, useRun, useWork, type Picked } from './parts';

// web/src/features/field-portal/SpendReceipt.tsx: a receipt added after the money was recorded. The To do closes once it is in.
export const SpendReceipt: ClientComp<{ id: string }> = ({ p: { id }, ctx }) => {
  const [file, setFile] = useState<Picked | null>(null);
  const { pending, msg, run } = useRun(ctx);
  const send = useWork();
  return (
    <View testID={`receipt-${id}`}>
      <PhotoPick file={file} set={setFile} label="Photo of the receipt" pdf />
      {file ? <Button label={pending ? 'Sending' : 'Add the receipt'} busy={pending} onPress={() => void run(() => send('spend_receipt', { id }, file), 'Receipt added.')} /> : null}
      <Msg m={msg} />
    </View>
  );
};
