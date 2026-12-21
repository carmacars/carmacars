import { Text, View } from 'react-native';
import { useApp, useLoad } from '@/app-state';
import { ago } from '@/logic/format';
import { space, type } from '@/theme';
import { Badge, Busy, Card, Empty, Failed, Row, Screen, Small } from '@/ui/kit';

// REQ-777: the staff inbox (REQ-698, migration 5692): every message, text, live chat and lead that is this person's to
// answer, newest first. The database filters the rows by role; a row opens its own page of the site's staff portal
// (field staff have no office pages, so their rows are read only).
interface Row_ { key: string; source: string; channel: string; who: string; preview: string; at: string; href: string; ref: string | null; state: string | null }
interface Inbox { scope: 'all' | 'sales' | 'field'; rows: Row_[] }
const CHANNEL: Record<string, string> = { email: 'Email', sms: 'Text', whatsapp: 'WhatsApp', portal: 'Portal', chat: 'Live chat', form: 'Form', messenger: 'Messenger', instagram: 'Instagram' };

export default function InboxTab() {
  const { api, open } = useApp();
  const list = useLoad<Inbox>('staff.inbox', () => api.call('staff.inbox') as Promise<{ ok: true; data: Inbox } | { ok: false; code: string; message: string }>);
  if (list.loading) return <Busy label="Loading your inbox" />;
  if (!list.data) return <Failed message={list.error ?? 'The inbox could not be loaded.'} onRetry={list.reload} />;
  const { scope, rows } = list.data;
  return (
    <Screen onRefresh={list.reload} refreshing={list.refreshing} testID="inbox">
      <Small style={{ marginBottom: space.md }}>{rows.length} in your inbox, the last 30 days, newest first.</Small>
      {!rows.length ? <Empty title="Nothing waiting" body="New messages, texts, chats and leads appear here as they come in." /> : null}
      {rows.map((r) => (
        <Card key={r.key} onPress={scope === 'field' ? undefined : () => open(r.href)} label={`${r.who}: ${r.preview}`} testID={`inbox-${r.key}`}>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={type.h3}>{r.who}</Text>
              <Small>{[CHANNEL[r.channel] ?? r.channel, r.ref, ago(r.at)].filter(Boolean).join(' · ')}</Small>
            </View>
            {r.state ? <Badge label={r.state.replace(/_/g, ' ')} /> : null}
          </Row>
          <Text style={[type.body, { marginTop: space.xs }]} numberOfLines={3}>{r.preview}</Text>
        </Card>
      ))}
    </Screen>
  );
}
