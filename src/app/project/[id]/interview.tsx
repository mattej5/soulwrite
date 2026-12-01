import { router, useLocalSearchParams } from 'expo-router';

import { Placeholder } from '@/components/placeholder';

export default function Interview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Placeholder
      title="Discovery interview"
      spec="04-screens.md (Discovery interview), 06-templates.md"
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      links={[{ label: 'Open the workspace', href: `/project/${id}` }]}
    />
  );
}
