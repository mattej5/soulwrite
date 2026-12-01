import { router, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, StateView } from '@/components/ui';
import { colors } from '@/lib/theme';

export default function NotFound() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <Stack.Screen options={{ title: 'Not found' }} />
      <StateView title="Page not found" body="Nothing lives at this address.">
        <Button label="Go to projects" kind="primary" onPress={() => router.replace('/')} />
      </StateView>
    </SafeAreaView>
  );
}
