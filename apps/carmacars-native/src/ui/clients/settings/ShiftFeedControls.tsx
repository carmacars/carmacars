// Mirrors web/src/features/shift-feed/ShiftFeedControls.tsx
import { useState } from 'react';
import { Linking, View } from 'react-native';
import { Button, Field, Notice, Row, Small, Wrap } from '@/ui/kit';
import { useCall, useCopy } from './_ui';
import type { ClientComp } from '../types';
import { appleAddUrl, CALS, calUrl, feedUrl, googleAddUrl, outlookAddUrl } from '../../../../../../web/src/features/shift-feed/links.ts';

type Scope = 'all' | 'mine';
interface FeedState { scopes: Scope[]; feeds: Array<{ scope: Scope; token: string | null; created_at: string | null }> }
export const ShiftFeedControls: ClientComp<{ scope: Scope; url: string | null; site: string }> = ({ p, ctx }) => {
  const { scope, url, site } = p;
  const { busy, fn } = useCall();
  const [, copy, copied] = useCopy();
  const [ask, setAsk] = useState<'regenerate' | 'revoke' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = async (action: 'create' | 'regenerate' | 'revoke') => {
    setErr(null);
    const r = await fn<FeedState>('settings.setShiftFeed', { scope, action });
    if (!r.ok) { setErr(r.message); return; }
    setAsk(null);

    ctx.reload();
  };
  const connect = async () => {
    setErr(null);
    const r = await fn<FeedState>('settings.setShiftFeed', { scope, action: 'create' });
    const token = r.ok ? r.data.feeds.find((f) => f.scope === scope)?.token ?? null : null;
    if (!r.ok || !token) { setErr(r.ok ? 'The calendar link could not be made. Please try again.' : r.message); return; }
    void Linking.openURL(googleAddUrl(feedUrl(site, token)));
    ctx.reload();
  };
  if (!url) {
    return (
      <View>
        <Row style={{ flexWrap: 'wrap' }}>
          <Button label={busy ? 'Working' : 'Connect Google Calendar'} busy={busy} onPress={() => void connect()} testID={`shift-feed-connect-${scope}`} />
          <Button label={busy ? 'Working' : 'Add to my calendar'} variant="outline" busy={busy} onPress={() => void run('create')} testID={`shift-feed-create-${scope}`} />
        </Row>
        {err ? <Notice tone="bad">{err}</Notice> : null}
      </View>
    );
  }
  return (
    <View>
      <Field label="Your private calendar link (keep it to yourself: anyone with it sees the shifts)" value={url} editable={false} selectTextOnFocus testID={`shift-feed-url-${scope}`} />
      {CALS.map((c) => {
        const u = calUrl(url, c.cal), t = c.cal === 'shifts' ? '' : `-${c.cal}`, name = c.name.toLowerCase();
        return (
          <View key={c.cal} testID={`shift-feed-cal-${scope}-${c.cal}`} style={{ marginBottom: 12 }}>
            <Small>{`${c.name}: ${c.what}`}</Small>
            <Wrap style={{ marginTop: 8 }}>
              <Button label={`Add ${name} to Google Calendar`} onPress={() => void Linking.openURL(googleAddUrl(u))} testID={`shift-feed-connect${t}-${scope}`} />
              <Button label="Apple Calendar" hint={`Add ${name}`} variant="outline" onPress={() => void Linking.openURL(appleAddUrl(u))} testID={`shift-feed-apple${t}-${scope}`} />
              <Button label="Outlook" hint={`Add ${name}`} variant="outline" onPress={() => void Linking.openURL(outlookAddUrl(u, `CarmaCars ${name}`))} testID={`shift-feed-outlook${t}-${scope}`} />
              <Button label={copied === c.cal ? 'Copied' : 'Copy link'} hint={c.name} variant="outline" onPress={() => copy(u, c.cal)} testID={`shift-feed-copy${t}-${scope}`} />
            </Wrap>
          </View>);
      })}
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={ask === 'regenerate' ? 'Yes, make a new link' : 'Regenerate link'} variant="outline" busy={busy && ask === 'regenerate'} disabled={busy} onPress={() => (ask === 'regenerate' ? void run('regenerate') : setAsk('regenerate'))} testID={`shift-feed-regenerate-${scope}`} />
        <Button label={ask === 'revoke' ? 'Yes, turn it off' : 'Turn off'} variant="outline" busy={busy && ask === 'revoke'} disabled={busy} onPress={() => (ask === 'revoke' ? void run('revoke') : setAsk('revoke'))} testID={`shift-feed-revoke-${scope}`} />
      </Row>
      {ask ? <View><Small>{ask === 'regenerate' ? 'The old link stops working: calendars that use it stop updating. Add the new one.' : 'The link stops working and the calendar stops updating.'}</Small><Button label="Cancel" variant="ghost" onPress={() => setAsk(null)} /></View> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
};
