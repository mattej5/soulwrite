import { useEffect, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';

import { colors, fonts, minTouch, motion, radius, space } from '@/lib/theme';

type ButtonProps = {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'plain';
  disabled?: boolean;
  style?: ViewStyle;
};

export function Button({ label, onPress, kind = 'secondary', disabled, style }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, styles[kind], disabled && styles.disabled, pressed && styles.pressed, style]}>
      <Text style={[styles.buttonText, kind === 'primary' && styles.primaryText, kind === 'danger' && styles.dangerText]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: Boolean(selected) }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        aria-label={label}
        placeholderTextColor={colors.muted}
        {...props}
        style={[styles.input, props.multiline && styles.multiline, props.style]}
      />
    </View>
  );
}

type DialogProps = { visible: boolean; title: string; onClose: () => void; children: ReactNode };

export function Dialog({ visible, title, onClose, children }: DialogProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close">
        <Pressable style={styles.dialog} onPress={() => {}}>
          <Text style={styles.dialogTitle} accessibilityRole="header">
            {title}
          </Text>
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function Toast({ text, action, onAction, onDone }: { text: string; action?: string; onAction?: () => void; onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, motion.undoMs);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <View style={styles.toast} accessibilityLiveRegion="polite">
      <Text style={styles.toastText}>{text}</Text>
      {action ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={styles.toastAction}>
          <Text style={styles.toastActionText}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ErrorBanner({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <Pressable onPress={onClose} style={styles.errorBanner} accessibilityRole="alert">
      <Text style={styles.errorText}>{text}</Text>
      <Text style={styles.errorClose}>Dismiss</Text>
    </Pressable>
  );
}

export const styles = StyleSheet.create({
  button: {
    minHeight: minTouch,
    paddingHorizontal: space.lg,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: colors.ink },
  secondary: { borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface },
  danger: { backgroundColor: colors.deleteFg },
  plain: {},
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
  buttonText: { fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink },
  primaryText: { color: colors.paper, fontFamily: fonts.sansBold },
  dangerText: { color: colors.surface, fontFamily: fonts.sansBold },
  chip: {
    minHeight: 36,
    paddingHorizontal: space.md,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink2 },
  chipTextOn: { color: colors.paper },
  label: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink2 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: radius.control,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    fontFamily: fonts.sans,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  multiline: { minHeight: 120, textAlignVertical: 'top' },
  scrim: { flex: 1, backgroundColor: 'rgba(30,26,21,0.35)', justifyContent: 'center', padding: space.xl },
  dialog: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    padding: space.xl,
    gap: space.md,
  },
  dialogTitle: { fontFamily: fonts.serifBold, fontSize: 20, color: colors.ink },
  toast: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    bottom: space.xl,
    maxWidth: 480,
    marginHorizontal: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.ink,
    borderRadius: radius.control,
    paddingLeft: space.lg,
    minHeight: 52,
  },
  toastText: { flex: 1, fontFamily: fonts.sans, fontSize: 15, color: colors.paper },
  toastAction: { minHeight: minTouch, minWidth: minTouch, paddingHorizontal: space.lg, justifyContent: 'center' },
  toastActionText: { fontFamily: fonts.sansBold, fontSize: 15, color: colors.glowRing },
  errorBanner: {
    flexDirection: 'row',
    gap: space.md,
    alignItems: 'center',
    backgroundColor: colors.deleteBg,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  errorText: { flex: 1, fontFamily: fonts.sans, fontSize: 14, color: colors.deleteFg },
  errorClose: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.deleteFg },
});
