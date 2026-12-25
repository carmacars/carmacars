import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Screen } from '@/ui/kit';
import { ListGroup, ListRow } from '@/ui/list';
import { chooseWidget, useWidgetChoices } from '@/widgets/choice';

// REQ-1369: Settings > Widget: what the CarmaCars widget shows on this phone. The list is the signed-in person's own.
export default function WidgetSettings() {
  const { choices, show } = useWidgetChoices();
  const pick = (value: string) => { void Haptics.selectionAsync().catch(() => undefined); void chooseWidget(value); };
  return (
    <Screen testID="widget-settings" grouped>
      <Stack.Screen options={{ title: 'Widget' }} />
      <ListGroup title="Show" foot={Platform.OS === 'ios' ? 'For one widget only: hold it on the Home Screen, then Edit Widget.' : 'Changes every CarmaCars widget on this phone.'}>
        {choices.length ? choices.map((c) => <ListRow key={c.value} label={c.name} picked={(show || 'auto') === c.value} onPress={() => pick(c.value)} testID={`widget-${c.value}`} />)
          : <ListRow label="Not ready yet" hint="Check your connection, then open this again" />}
      </ListGroup>
    </Screen>
  );
}
