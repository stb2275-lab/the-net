import React, { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { s } from './ui';
import { color, space } from '../theme';
import { useI18n } from '../lib/i18n';

// Feature self-explanation audit E-02: the phone's own date and time pickers instead of typed text. The value stays
// YYYY-MM-DD for a date and HH:MM (24 hour) for a time, the same as the API forms expect; the time is shown in 12-hour form.
export function DateTimeField({ label, mode, value, onChange, testID }: { label: string; mode: 'date' | 'time'; value: string; onChange: (v: string) => void; testID?: string }) {
  const { locale } = useI18n();
  const [open, setOpen] = useState(false);
  const loc = locale === 'es' ? 'es-US' : 'en-US';
  const asDate = (() => {
    if (mode === 'date') { const [y, m, d] = (value || '').split('-').map(Number); return y ? new Date(y, m - 1, d, 12) : new Date(); }
    const [h, mi] = (value || '').split(':').map(Number); const d = new Date(); if (!Number.isNaN(h)) d.setHours(h, mi || 0, 0, 0); return d;
  })();
  const shown = !value ? '' : mode === 'date' ? new Intl.DateTimeFormat(loc, { dateStyle: 'full' }).format(asDate) : new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit' }).format(asDate);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <View style={{ marginBottom: space(3) }}>
      <Text style={s.label}>{label}</Text>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)} style={s.input}>
        <Text style={{ color: value ? color.ink : color.inkSoft, fontSize: 16 }}>{shown || '—'}</Text>
      </Pressable>
      {open ? <DateTimePicker value={asDate} mode={mode} is24Hour={false} display={Platform.OS === 'ios' ? 'spinner' : 'default'}
        onChange={(ev, d) => {
          setOpen(Platform.OS === 'ios' && ev.type !== 'dismissed');
          if (ev.type === 'dismissed' || !d) { setOpen(false); return; }
          onChange(mode === 'date' ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : `${pad(d.getHours())}:${pad(d.getMinutes())}`);
        }} /> : null}
    </View>
  );
}
