import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps, type TextProps, type ViewStyle, type StyleProp } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { color, font, radius, space } from '../theme';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';

export function Screen({ children, refreshing, onRefresh, dark, testID, edges = ['top'] }: { children: React.ReactNode; refreshing?: boolean; onRefresh?: () => void; dark?: boolean; testID?: string; edges?: ('top' | 'bottom')[] }) {
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: dark ? color.emerald950 : color.ivory100 }}>
      <ScrollView testID={testID} contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={color.gold500} /> : undefined}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export const Eyebrow = ({ children, light }: { children: React.ReactNode; light?: boolean }) =>
  <Text style={[s.eyebrow, light && { color: color.gold400 }]}>{children}</Text>;
export const H1 = ({ children, light }: { children: React.ReactNode; light?: boolean }) =>
  <Text accessibilityRole="header" style={[s.h1, light && { color: color.ivory50 }]}>{children}</Text>;
export const H2 = ({ children, light }: { children: React.ReactNode; light?: boolean }) =>
  <Text accessibilityRole="header" style={[s.h2, light && { color: color.ivory50 }]}>{children}</Text>;
export const P = ({ children, muted, light, style, ...rest }: Omit<TextProps, 'style'> & { children: React.ReactNode; muted?: boolean; light?: boolean; style?: object }) =>
  <Text {...rest} style={[s.p, muted && { color: color.inkSoft }, light && { color: color.ivory200 }, rest.onPress && { color: color.gold700, fontWeight: '600' }, style]}>{children}</Text>;

export function Card({ children, dark, style, testID, onPress, label }: { children: React.ReactNode; dark?: boolean; style?: StyleProp<ViewStyle>; testID?: string; onPress?: () => void; label?: string }) {
  const body = <View testID={onPress ? undefined : testID} style={[s.card, dark && s.cardDark, style]}>{children}</View>;
  return onPress ? <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={({ pressed }) => pressed && { opacity: 0.85 }}>{body}</Pressable> : body;
}

export function Button({ title, onPress, kind = 'gold', disabled, busy, testID, small }: { title: string; onPress: () => void; kind?: 'gold' | 'dark' | 'line' | 'danger'; disabled?: boolean; busy?: boolean; testID?: string; small?: boolean }) {
  const bg = kind === 'gold' ? color.gold500 : kind === 'dark' ? color.emerald950 : kind === 'danger' ? color.danger : 'transparent';
  const fg = kind === 'gold' ? color.emerald950 : kind === 'line' ? color.emerald950 : color.ivory50;
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ disabled: !!(disabled || busy) }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [s.btn, small && s.btnSmall, { backgroundColor: bg, borderColor: kind === 'line' ? color.emerald950 : bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, small && { fontSize: 14 }, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, testID, ...rest }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: space(3) }}>
      <Text style={s.label}>{label}</Text>
      <TextInput testID={testID} accessibilityLabel={label} placeholderTextColor={color.inkSoft} style={[s.input, rest.multiline && { minHeight: 110, textAlignVertical: 'top' }]} {...rest} />
    </View>
  );
}

export function Chip({ label, active, onPress, testID, hint }: { label: string; active?: boolean; onPress: () => void; testID?: string; hint?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityHint={hint} accessibilityState={{ selected: !!active }} onPress={onPress}
      style={[s.chip, active && { backgroundColor: color.emerald950, borderColor: color.emerald950 }]}>
      <Text style={{ color: active ? color.gold300 : color.emerald900, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

export function Notice({ children, tone = 'info', testID }: { children: React.ReactNode; tone?: 'info' | 'error' | 'ok'; testID?: string }) {
  const bg = tone === 'error' ? '#f4ddd8' : tone === 'ok' ? '#dfeadf' : color.ivory200;
  return <View testID={testID} accessibilityRole={tone === 'error' ? 'alert' : undefined} style={[s.notice, { backgroundColor: bg }]}><Text style={{ color: tone === 'error' ? color.danger : color.ink, fontSize: 14, lineHeight: 20 }}>{children}</Text></View>;
}

export function Loading() {
  const { t } = useI18n();
  return <View style={{ padding: space(8), alignItems: 'center' }} accessibilityLabel={t.loading}><ActivityIndicator color={color.gold700} /></View>;
}

/** Shared state block: loading spinner, an error with retry, or the offline banner above live content. */
export function LoadState({ loading, error, offline, onRetry, hasData }: { loading: boolean; error: unknown; offline?: boolean; onRetry: () => void; hasData: boolean }) {
  const { t } = useI18n();
  if (loading && !hasData) return <Loading />;
  if (error && !hasData) return <View><Notice tone="error">{errorText(error, t)}</Notice><Button kind="line" title={t.retry} onPress={onRetry} /></View>;
  if (offline) return <Notice testID="offline-banner">{t.offline}</Notice>;
  return null;
}

export const Row = ({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space(2) }, style]}>{children}</View>;
export const Divider = () => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginVertical: space(3) }} />;

export function ListItem({ title, subtitle, note, noteTestID, onPress, testID, right }: { title: string; subtitle?: string | null; note?: string | null; noteTestID?: string; onPress?: () => void; testID?: string; right?: React.ReactNode }) {
  return (
    <Pressable testID={testID} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} onPress={onPress} style={({ pressed }) => [s.item, pressed && { backgroundColor: color.ivory200 }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, color: color.ink, fontWeight: '600' }}>{title}</Text>
        {subtitle ? <Text style={{ fontSize: 13, color: color.inkSoft, marginTop: 2 }} numberOfLines={2}>{subtitle}</Text> : null}
        {note ? <Text style={{ fontSize: 13, color: color.ink, marginTop: 4 }} testID={noteTestID}>{note}</Text> : null}
      </View>
      {right ?? (onPress ? <Text style={{ color: color.gold700, fontSize: 18 }}>›</Text> : null)}
    </Pressable>
  );
}

export const s = StyleSheet.create({
  screen: { padding: space(5), paddingBottom: space(16) },
  eyebrow: { color: color.gold700, fontSize: 12, letterSpacing: 1.6, textTransform: 'uppercase', fontWeight: '700', marginBottom: space(1) },
  h1: { fontFamily: font.serif, fontSize: 30, lineHeight: 36, color: color.emerald950, marginBottom: space(3) },
  h2: { fontFamily: font.serif, fontSize: 22, lineHeight: 28, color: color.emerald950, marginBottom: space(2) },
  p: { fontSize: 15, lineHeight: 22, color: color.ink, marginBottom: space(2) },
  card: { backgroundColor: color.ivory50, borderRadius: radius, borderWidth: 1, borderColor: color.line, padding: space(4), marginBottom: space(4) },
  cardDark: { backgroundColor: color.emerald900, borderColor: color.emerald700 },
  btn: { borderRadius: 999, borderWidth: 1, paddingVertical: space(3), paddingHorizontal: space(5), alignItems: 'center', justifyContent: 'center', marginVertical: space(1.5), minHeight: 46 },
  btnSmall: { paddingVertical: space(2), paddingHorizontal: space(4), minHeight: 36 },
  btnText: { fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },
  label: { fontSize: 13, fontWeight: '600', color: color.emerald800, marginBottom: space(1) },
  input: { backgroundColor: color.white, borderWidth: 1, borderColor: color.line, borderRadius: 10, paddingHorizontal: space(3), paddingVertical: space(3), fontSize: 16, color: color.ink },
  chip: { borderWidth: 1, borderColor: color.line, borderRadius: 999, paddingHorizontal: space(3), paddingVertical: space(1.5), backgroundColor: color.ivory50 },
  notice: { borderRadius: 10, padding: space(3), marginBottom: space(3) },
  item: { flexDirection: 'row', alignItems: 'center', paddingVertical: space(3), paddingHorizontal: space(1), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, gap: space(2) },
});
