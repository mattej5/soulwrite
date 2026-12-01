import { Stack, useLocalSearchParams } from 'expo-router';

import { WorkspaceProvider } from '@/lib/workspace';
import { colors } from '@/lib/theme';

export default function ProjectLayout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <WorkspaceProvider key={id} projectId={id}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.paper } }} />
    </WorkspaceProvider>
  );
}
