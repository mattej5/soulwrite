import type { AndroidSymbol, SFSymbol } from 'expo-symbols';
import { SymbolView } from 'expo-symbols';
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';

import { colors, fonts, minTouch, motion, radius, space, displayScale } from '@/lib/theme';

export type IconName = {
  ios: SFSymbol;
  android: AndroidSymbol;
  web: AndroidSymbol;
};

export const icons = {
  back: { ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' },
  close: { ios: 'xmark', android: 'close', web: 'close' },
  add: { ios: 'plus', android: 'add', web: 'add' },
  mic: { ios: 'mic', android: 'mic', web: 'mic' },
  idea: { ios: 'lightbulb', android: 'lightbulb', web: 'lightbulb' },
  stop: { ios: 'stop.fill', android: 'stop', web: 'stop' },
  more: { ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' },
  lock: { ios: 'lock.fill', android: 'lock', web: 'lock' },
  projects: { ios: 'doc.text', android: 'description', web: 'description' },
  voice: { ios: 'mic', android: 'mic', web: 'mic' },
  account: {
    ios: 'person.crop.circle',
    android: 'account_circle',
    web: 'account_circle',
  },
  mail: { ios: 'envelope', android: 'mail', web: 'mail' },
  bible: { ios: 'book', android: 'menu_book', web: 'menu_book' },
  check: { ios: 'checkmark', android: 'check', web: 'check' },
  send: { ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' },
  down: { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' },
  stats: { ios: 'chart.bar', android: 'bar_chart', web: 'bar_chart' },
  history: { ios: 'clock.arrow.circlepath', android: 'history', web: 'history' },
  copy: { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' },
  posted: { ios: 'checkmark.circle', android: 'check_circle', web: 'check_circle' },
  images: { ios: 'photo.on.rectangle', android: 'photo_library', web: 'photo_library' },
  drag: { ios: 'line.3.horizontal', android: 'drag_handle', web: 'drag_handle' },
  share: { ios: 'square.and.arrow.up', android: 'share', web: 'share' },
  unposted: { ios: 'circle', android: 'radio_button_unchecked', web: 'radio_button_unchecked' },
} satisfies Record<string, IconName>;

export function Icon({ name, size = 22, color = colors.ink }: { name: IconName; size?: number; color?: string }) {
  return <SymbolView name={name} size={size} tintColor={color} weight="medium" accessible={false} />;
}

export function IconButton({ icon, label, onPress, color = colors.ink }: { icon: IconName; label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}>
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

export function StateView({ title, body, loading, children }: { title?: string; body?: string; loading?: boolean; children?: ReactNode }) {
  return (
    <View style={styles.state} accessibilityLiveRegion="polite">
      {loading ? <ActivityIndicator color={colors.ink} /> : null}
      {title ? (
        <Text style={styles.stateTitle} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
          {title}
        </Text>
      ) : null}
      {body ? <Text style={styles.stateBody}>{body}</Text> : null}
      {children ? <View style={styles.stateActions}>{children}</View> : null}
    </View>
  );
}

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
      <Text style={[styles.buttonText, kind === 'primary' && styles.primaryText, kind === 'danger' && styles.dangerText, kind === 'plain' && styles.plainText]}>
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
      <TextInput aria-label={label} placeholderTextColor={colors.muted} {...props} style={[styles.input, props.multiline && styles.multiline, props.style]} />
    </View>
  );
}

type DialogProps = {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
};

export function Dialog({ visible, title, onClose, children }: DialogProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close">
        <Pressable style={styles.dialog} onPress={() => {}} accessibilityViewIsModal>
          <Text style={styles.dialogTitle} accessibilityRole="header" maxFontSizeMultiplier={displayScale}>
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
    paddingHorizontal: space.xl,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: colors.ink },
  secondary: {
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: colors.surface,
  },
  danger: { backgroundColor: colors.deleteFg },
  plain: { paddingHorizontal: space.md },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.78 },
  buttonText: { fontFamily: fonts.sansMedium, fontSize: 16, color: colors.ink },
  primaryText: { color: colors.paper, fontFamily: fonts.sansBold },
  dangerText: { color: colors.surface, fontFamily: fonts.sansBold },
  plainText: { color: colors.accent },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    backgroundColor: 'transparent',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontFamily: fonts.sans, fontSize: 14, color: colors.ink2 },
  chipTextOn: { color: colors.paper, fontFamily: fonts.sansMedium },
  label: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.ink2 },
  input: {
    minHeight: 50,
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
  multiline: { minHeight: 120, lineHeight: 22, textAlignVertical: 'top' },
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(30,26,21,0.4)',
    justifyContent: 'center',
    padding: space.xl,
  },
  dialog: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.xxl,
    gap: space.md,
    boxShadow: '0 12px 32px rgba(30,26,21,0.18)',
  },
  dialogTitle: {
    fontFamily: fonts.serifBold,
    fontSize: 21,
    lineHeight: 28,
    color: colors.ink,
    marginBottom: space.xs,
  },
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
    boxShadow: '0 8px 24px rgba(30,26,21,0.22)',
  },
  toastText: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 15,
    lineHeight: 21,
    color: colors.paper,
    paddingVertical: space.md,
  },
  toastAction: {
    minHeight: minTouch,
    minWidth: minTouch,
    paddingHorizontal: space.lg,
    justifyContent: 'center',
  },
  toastActionText: {
    fontFamily: fonts.sansBold,
    fontSize: 15,
    color: colors.glowRing,
  },
  errorBanner: {
    flexDirection: 'row',
    gap: space.md,
    alignItems: 'center',
    backgroundColor: colors.deleteBg,
    paddingHorizontal: space.xl,
    minHeight: minTouch,
    paddingVertical: space.sm,
  },
  errorText: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: colors.deleteFg,
  },
  errorClose: {
    fontFamily: fonts.sansBold,
    fontSize: 14,
    color: colors.deleteFg,
  },
  iconButton: {
    width: minTouch,
    height: minTouch,
    borderRadius: radius.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPressed: { backgroundColor: colors.sunk },
  state: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    padding: space.xxl,
    backgroundColor: colors.paper,
  },
  stateTitle: {
    fontFamily: fonts.serifBold,
    fontSize: 24,
    color: colors.ink,
    textAlign: 'center',
  },
  stateBody: {
    fontFamily: fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 360,
  },
  stateActions: {
    marginTop: space.sm,
    gap: space.sm,
    alignSelf: 'stretch',
    maxWidth: 320,
    width: '100%',
    marginHorizontal: 'auto',
  },
});
