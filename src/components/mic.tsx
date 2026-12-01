import { useRef, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Icon, icons } from '@/components/ui';
import { colors } from '@/lib/theme';

// The native module is missing in Expo Go; the mic then stays hidden instead of crashing the app.
type SpeechModule = typeof import('expo-speech-recognition');
let speech: SpeechModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  speech = require('expo-speech-recognition') as SpeechModule;
} catch {
  speech = null;
}

const available = (() => {
  try {
    return Boolean(speech?.ExpoSpeechRecognitionModule.isRecognitionAvailable());
  } catch {
    return false;
  }
})();

type Props = { value: string; onChange: (text: string) => void; disabled?: boolean };

// Dictation fills the field; the author reads it and sends it. It never sends on its own.
export function MicButton(props: Props) {
  if (!speech || !available) return null;
  return <Mic {...props} module={speech} />;
}

function Mic({ value, onChange, disabled, module }: Props & { module: SpeechModule }) {
  const [listening, setListening] = useState(false);
  const base = useRef('');
  const mine = useRef(false);

  module.useSpeechRecognitionEvent('result', (e) => {
    if (!mine.current) return;
    const said = e.results[0]?.transcript ?? '';
    onChange(base.current ? `${base.current} ${said}` : said);
  });
  module.useSpeechRecognitionEvent('end', () => {
    mine.current = false;
    setListening(false);
  });
  module.useSpeechRecognitionEvent('error', () => {
    mine.current = false;
    setListening(false);
  });

  async function toggle() {
    const m = module.ExpoSpeechRecognitionModule;
    if (listening) {
      m.stop();
      return;
    }
    const perm = await m.requestPermissionsAsync();
    if (!perm.granted) return;
    base.current = value.trim();
    mine.current = true;
    setListening(true);
    m.start({ lang: 'en-US', interimResults: true, continuous: true });
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={listening ? 'Stop dictation' : 'Dictate'}
      accessibilityState={{ disabled: Boolean(disabled), busy: listening }}
      disabled={disabled}
      onPress={toggle}
      hitSlop={6}
      style={[styles.mic, listening && styles.on, disabled && { opacity: 0.4 }]}>
      <Icon name={listening ? icons.stop : icons.mic} size={20} color={listening ? colors.paper : colors.ink} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mic: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  on: { backgroundColor: colors.deleteFg, borderColor: colors.deleteFg },
});
