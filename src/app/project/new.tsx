import { Text } from 'react-native';

import { Placeholder } from '@/components/placeholder';
import { templateList } from '@/lib/templates';
import { colors, fonts } from '@/lib/theme';

export default function NewProject() {
  return (
    <Placeholder
      title="New project"
      spec="04-screens.md (New project), 06-templates.md"
      links={[
        { label: 'Start with questions', href: '/project/sample/interview' },
        { label: 'Skip, just talk it out', href: '/project/sample' },
      ]}>
      {templateList.map((t) => (
        <Text key={t.type} style={{ fontFamily: fonts.sans, fontSize: 15, color: colors.ink2 }}>
          {t.label}: {t.description}
        </Text>
      ))}
    </Placeholder>
  );
}
