import React from 'react';
import { Text, View } from 'react-native';
import { s } from './ui';
import { color, space } from '../theme';

// Web build of the date and time field (audit E-02): the browser's own date and time pickers. The browser shows the time in the
// reader's 12 or 24 hour form; the value stays YYYY-MM-DD or HH:MM.
export function DateTimeField({ label, mode, value, onChange, testID }: { label: string; mode: 'date' | 'time'; value: string; onChange: (v: string) => void; testID?: string }) {
  return (
    <View style={{ marginBottom: space(3) }}>
      <Text style={s.label}>{label}</Text>
      {React.createElement('input', { type: mode, value, 'data-testid': testID, 'aria-label': label, onChange: (e: { target: { value: string } }) => onChange(e.target.value),
        style: { fontSize: 16, padding: 12, borderRadius: 10, border: `1px solid ${color.line}`, backgroundColor: color.white, color: color.ink, fontFamily: 'inherit' } })}
    </View>
  );
}
