import { Text } from 'react-native';

import { Placeholder } from '@/components/placeholder';
import { useAuth } from '@/lib/auth';
import { colors, fonts } from '@/lib/theme';

export default function Account() {
  const { session, preview } = useAuth();
  return (
    <Placeholder title="Account" spec="04-screens.md (Account), 02-auth-and-access.md">
      <Text style={{ fontFamily: fonts.sans, fontSize: 15, color: colors.ink2 }}>
        {preview ? 'Preview mode: Supabase is not configured.' : (session?.user.email ?? '')}
      </Text>
    </Placeholder>
  );
}
