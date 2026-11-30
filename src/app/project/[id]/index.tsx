import { useLocalSearchParams } from 'expo-router';
import { Text, useWindowDimensions } from 'react-native';

import { Placeholder } from '@/components/placeholder';
import { breakpoints, colors, fonts } from '@/lib/theme';

export default function Workspace() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const layout = width >= breakpoints.regular ? 'regular (side panel)' : 'compact (chat sheet)';

  return (
    <Placeholder
      title="Workspace"
      spec="04-screens.md (Workspace), 05-interactions.md"
      links={[
        { label: 'Story bible', href: `/project/${id}/bible` },
        { label: 'Discovery interview', href: `/project/${id}/interview` },
      ]}>
      <Text style={{ fontFamily: fonts.sans, fontSize: 15, color: colors.ink2 }}>
        Project {id} · layout: {layout}
      </Text>
    </Placeholder>
  );
}
