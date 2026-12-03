import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from './supabase';

export type FeedbackKind = 'problem' | 'idea';

export async function sendFeedback(kind: FeedbackKind, body: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('feedback').insert({
    kind,
    body: body.trim(),
    platform: Platform.OS,
    app_version: Constants.expoConfig?.version ?? null,
  });
  if (error) throw error;
}
