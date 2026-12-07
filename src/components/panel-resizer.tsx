import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';

import { colors } from '@/lib/theme';

// The side panel (chat, bible, images) is as wide as the author drags it. Saved on this device only.
export const PANEL_MIN = 300;
export const PANEL_MAX = 720;
const DEFAULT = 380;
const KEY = 'soulwrite:panel-width';

const clamp = (w: number) => Math.min(PANEL_MAX, Math.max(PANEL_MIN, Math.round(w)));

export function usePanelWidth() {
  const [width, set] = useState(DEFAULT);
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => raw && set(clamp(Number(raw)) || DEFAULT))
      .catch(() => {});
  }, []);
  return [width, (w: number) => {
    const next = clamp(w);
    set(next);
    AsyncStorage.setItem(KEY, String(next)).catch(() => {});
  }] as const;
}

// A strip on the panel's left edge. Drag left to widen, right to narrow.
export function PanelResizer({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  const start = useRef(width);
  const [live, setLive] = useState(false);
  const pan = usePanGesture({
    runOnJS: true,
    minDistance: 2,
    onActivate: () => {
      start.current = width;
      setLive(true);
    },
    onUpdate: (e) => onChange(start.current - e.translationX),
    onFinalize: () => setLive(false),
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        accessibilityRole="adjustable"
        accessibilityLabel="Resize side panel"
        accessibilityValue={{ min: PANEL_MIN, max: PANEL_MAX, now: width }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(width + (e.nativeEvent.actionName === 'increment' ? 40 : -40))}
        style={[styles.strip, Platform.OS === 'web' && ({ cursor: 'col-resize' } as object)]}>
        <View style={[styles.line, live && styles.lineLive]} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  strip: { position: 'absolute', left: -8, top: 0, bottom: 0, width: 16, zIndex: 10, alignItems: 'center' },
  line: { width: 2, flex: 1, backgroundColor: 'transparent' },
  lineLive: { backgroundColor: colors.accent },
});
