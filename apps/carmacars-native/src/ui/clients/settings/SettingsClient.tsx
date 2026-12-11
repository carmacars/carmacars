// Mirrors web/src/features/admin/SettingsClient.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Small } from '@/ui/kit';
import { pickPhoto, say, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

const UPLOAD = {
  light: ['Logo for light backgrounds (SVG, PNG or WebP, under 1 MB)', 'Logo saved.'],
  dark: ['Logo for dark backgrounds (SVG, PNG or WebP, under 1 MB)', 'Logo saved.'],
  favicon: ['Browser tab icon (square SVG or PNG, at least 512 by 512)', 'Icon saved.'],
  og: ['Sharing image for links on social apps (PNG or JPEG, 1200 by 630, under 3 MB)', 'Sharing image saved.']
} as const;

export const LogoUpload: ClientComp<{ which: 'light' | 'dark' | 'favicon' | 'og' }> = ({ p, ctx }) => {
  const [label, done] = UPLOAD[p.which];
  const { busy, fn } = useCall();
  const [msg, setMsg] = useState<Say>(null);
  return (
    <View>
      <Small>{label}</Small>
      <Button label={busy ? 'Uploading' : 'Upload'} variant="outline" busy={busy} testID={`logo-${p.which}`} onPress={async () => {
        const f = await pickPhoto();
        if (!f.ok) { if (f.text) setMsg({ ok: false, text: f.text }); return; }
        const r = await fn('settings.uploadLogo', { which: p.which, file: f.file });
        setMsg(say(r, done)); if (r.ok) ctx.reload();
      }} />
      <Status s={msg} />
    </View>
  );
};
