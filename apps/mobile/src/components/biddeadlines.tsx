import React, { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Card, H2, P, Field, Button, Notice } from './ui';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { color } from '../theme';

type Rule = { enabled: boolean; daysBefore: number };

// Website RR-133 (S25-0634): the member's own rule for government bid deadline notices (GET/PUT /v1/notifications/bid-deadlines).
// On by default, 3 days before the due date. Owners, managers and sales reps of a business watching or preparing a bid get these notices.
export function BidDeadlineRule() {
  const { t } = useI18n();
  const { data, reload } = useLoad(() => api<Rule>('/v1/notifications/bid-deadlines'), []);
  const [edit, setEdit] = useState<{ enabled: boolean; days: string } | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const v = edit ?? { enabled: data.enabled, days: String(data.daysBefore) };
  const summary = data.enabled
    ? (data.daysBefore === 0 ? t.bdlOnDue : data.daysBefore === 1 ? t.bdlOnOne : t.bdlOnDays.replace('{n}', String(data.daysBefore)))
    : t.bdlOff;
  const save = async () => {
    setMsg(null);
    const n = Number(v.days);
    if (!/^\d{1,2}$/.test(v.days.trim()) || n > 60) { setMsg({ tone: 'error', text: t.bdlInvalid }); return; }
    setBusy(true);
    try { await api('/v1/notifications/bid-deadlines', { method: 'PUT', body: { enabled: v.enabled, daysBefore: n } }); setEdit(null); reload(); setMsg({ tone: 'ok', text: t.bdlSaved }); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <Card testID="bid-deadline-rule">
      <H2>{t.bdlTitle}</H2>
      <P muted style={{ fontSize: 13 }} testID="bid-deadline-summary">{`${summary} ${t.bdlWho}`}</P>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
        <Text style={{ fontSize: 15, color: color.ink }}>{t.bdlToggle}</Text>
        <Switch testID="bid-deadline-enabled" accessibilityLabel={t.bdlToggle} value={v.enabled} onValueChange={x => setEdit({ ...v, enabled: x })} />
      </View>
      <Field label={t.bdlDays} value={v.days} onChangeText={x => setEdit({ ...v, days: x })} keyboardType="number-pad" testID="bid-deadline-days" />
      <Button small title={t.bdlSave} busy={busy} disabled={!edit} onPress={save} testID="bid-deadline-save" />
      {msg ? <Notice tone={msg.tone} testID="bid-deadline-msg">{msg.text}</Notice> : null}
    </Card>
  );
}
