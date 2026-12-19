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
export function BidDeadlineRule() { return <DeadlineRule kind="bid" />; }
// Website RR-152 (S25-0635): the same rule for grant deadline notices (GET/PUT /v1/notifications/grant-deadlines), on by default 7 days before the close date.
export function GrantDeadlineRule() { return <DeadlineRule kind="grant" />; }

function DeadlineRule({ kind }: { kind: 'bid' | 'grant' }) {
  const { t: all } = useI18n();
  const tx = all as unknown as Record<string, string>;
  const pre = kind === 'bid' ? 'bdl' : 'gdl';
  const t = new Proxy({} as Record<string, string>, { get: (_o, k: string) => tx[pre + k] ?? tx['bdl' + k] });
  const id = `${kind}-deadline`;
  const { data, reload } = useLoad(() => api<Rule>(`/v1/notifications/${kind}-deadlines`), [kind]);
  const [edit, setEdit] = useState<{ enabled: boolean; days: string } | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const v = edit ?? { enabled: data.enabled, days: String(data.daysBefore) };
  const summary = data.enabled
    ? (data.daysBefore === 0 ? t.OnDue : data.daysBefore === 1 ? t.OnOne : t.OnDays.replace('{n}', String(data.daysBefore)))
    : t.Off;
  const save = async () => {
    setMsg(null);
    const n = Number(v.days);
    if (!/^\d{1,2}$/.test(v.days.trim()) || n > 60) { setMsg({ tone: 'error', text: t.Invalid }); return; }
    setBusy(true);
    try { await api(`/v1/notifications/${kind}-deadlines`, { method: 'PUT', body: { enabled: v.enabled, daysBefore: n } }); setEdit(null); reload(); setMsg({ tone: 'ok', text: t.Saved }); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, all) }); } finally { setBusy(false); }
  };
  return (
    <Card testID={`${id}-rule`}>
      <H2>{t.Title}</H2>
      <P muted style={{ fontSize: 13 }} testID={`${id}-summary`}>{`${summary} ${t.Who}`}</P>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
        <Text style={{ fontSize: 15, color: color.ink }}>{t.Toggle}</Text>
        <Switch testID={`${id}-enabled`} accessibilityLabel={t.Toggle} value={v.enabled} onValueChange={x => setEdit({ ...v, enabled: x })} />
      </View>
      <Field label={t.Days} value={v.days} onChangeText={x => setEdit({ ...v, days: x })} keyboardType="number-pad" testID={`${id}-days`} />
      <Button small title={t.Save} busy={busy} disabled={!edit} onPress={save} testID={`${id}-save`} />
      {msg ? <Notice tone={msg.tone} testID={`${id}-msg`}>{msg.text}</Notice> : null}
    </Card>
  );
}
