import React, { useState } from 'react';
import { Switch as RNSwitch, Text, View } from 'react-native';
import { Screen, H1, H2, P, Card, Chip, Field, Button, Notice, LoadState, Divider } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { color } from '../../src/theme';
import type { Strings } from '../../src/lib/strings';
import { BidDeadlineRule, GrantDeadlineRule } from '../../src/components/biddeadlines';
import { withMember } from '../../src/components/membergate';

type Mode = 'immediate' | 'daily' | 'weekly' | 'off';
type Channel = 'in_app' | 'push' | 'email' | 'sms';
type Prefs = { events: { event: string; channels: Record<Channel, Mode> }[]; settings: { quiet_start: string | null; quiet_end: string | null; digest_hour: number } | null };
type Texts = { verified: boolean; maskedPhone: string | null; updates: boolean; events: boolean; textNotice: string; mode: string };

const CHANNELS: [Channel, keyof Strings][] = [['in_app', 'chInApp'], ['push', 'chPush'], ['email', 'chEmail'], ['sms', 'chSms']];
const MODES: [Mode, keyof Strings][] = [['immediate', 'mImmediate'], ['daily', 'mDaily'], ['weekly', 'mWeekly'], ['off', 'mOff']];
function Switch({ label, value, disabled, onValueChange, testID }: { label: string; value: boolean; disabled?: boolean; onValueChange: (v: boolean) => void; testID: string }) {
  return <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
    <Text style={{ fontSize: 15, color: color.ink }}>{label}</Text>
    <RNSwitch testID={testID} accessibilityLabel={label} value={value} disabled={disabled} onValueChange={onValueChange} />
  </View>;
}
const human = (k: string) => { const s = k.replace(/[._]/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };

// Notification preferences (GET/PUT /v1/notifications/preferences) and member text consent (GET/PUT /v1/admin-messages/text/preferences),
// the same settings as the website's Settings, Notifications and Member texts tabs. Texts are test only: nothing is sent.
function NotificationSettings() {
  const { t } = useI18n();
  const { me } = useSession();
  const [changes, setChanges] = useState<Record<string, Mode>>({});
  const [quiet, setQuiet] = useState<{ start: string; end: string } | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const prefs = useLoad(() => api<Prefs>('/v1/notifications/preferences'), [me?.user.id]);
  const texts = useLoad(() => api<Texts>('/v1/admin-messages/text/preferences'), [me?.user.id]);
  const [tx, setTx] = useState<{ updates: boolean; events: boolean } | null>(null);
  const mode = (e: string, c: Channel, base: Mode) => changes[`${e}|${c}`] ?? base;
  const q = quiet ?? { start: prefs.data?.settings?.quiet_start?.slice(0, 5) ?? '', end: prefs.data?.settings?.quiet_end?.slice(0, 5) ?? '' };

  const save = async () => {
    setMsg(null); setBusy(true);
    try {
      const list = Object.entries(changes).map(([k, m]) => { const [event, channel] = k.split('|'); return { event, channel, mode: m }; });
      const body: Record<string, unknown> = { changes: list };
      if (quiet) { body.quietStart = quiet.start || null; body.quietEnd = quiet.end || null; }
      await api('/v1/notifications/preferences', { method: 'PUT', body });
      setChanges({}); setQuiet(null); prefs.reload(); setMsg({ tone: 'ok', text: t.prefsSaved });
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const saveTexts = async (v: { updates: boolean; events: boolean }) => {
    setMsg(null);
    try { await api('/v1/admin-messages/text/preferences', { method: 'PUT', body: v }); setTx(null); texts.reload(); setMsg({ tone: 'ok', text: t.prefsSaved }); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const tv = texts.data ? (tx ?? { updates: texts.data.updates, events: texts.data.events }) : null;
  return (
    <Screen testID="notification-settings" refreshing={prefs.loading} onRefresh={() => { prefs.reload(); texts.reload(); }} edges={['bottom']}>
      <H1>{t.notifSettings}</H1>
      {msg ? <Notice tone={msg.tone} testID="prefs-result">{msg.text}</Notice> : null}
      {texts.data && tv ? <Card testID="member-texts">
        <H2>{t.memberTexts}</H2>
        <P>{texts.data.textNotice}</P>
        <P muted style={{ fontSize: 13 }} testID="texts-phone">{texts.data.verified ? `${t.verifiedMobile} ${texts.data.maskedPhone}` : t.noVerifiedMobile}</P>
        <Switch label={t.textUpdates} value={tv.updates} disabled={!texts.data.verified} onValueChange={v => setTx({ ...tv, updates: v })} testID="text-updates" />
        <Switch label={t.textEvents} value={tv.events} disabled={!texts.data.verified} onValueChange={v => setTx({ ...tv, events: v })} testID="text-events" />
        <Button small title={t.save} disabled={!texts.data.verified || !tx} onPress={() => saveTexts(tv)} testID="texts-save" />
        {texts.data.updates || texts.data.events ? <Button small kind="line" title={t.withdrawTexts} onPress={() => saveTexts({ updates: false, events: false })} testID="texts-withdraw" /> : null}
        <P muted style={{ fontSize: 12 }}>{t.textsTestOnly}</P>
      </Card> : null}
      {me ? <BidDeadlineRule key={me.user.id} /> : null}
      {me ? <GrantDeadlineRule key={'g' + me.user.id} /> : null}
      <LoadState loading={prefs.loading} error={prefs.error} onRetry={prefs.reload} hasData={!!prefs.data} />
      {prefs.data ? <>
        <H2>{t.quietHours}</H2>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}><Field label={t.quietStart} value={q.start} onChangeText={v => setQuiet({ ...q, start: v })} placeholder="22:00" testID="quiet-start" /></View>
          <View style={{ flex: 1 }}><Field label={t.quietEnd} value={q.end} onChangeText={v => setQuiet({ ...q, end: v })} placeholder="07:00" testID="quiet-end" /></View>
        </View>
        <Button title={t.save} busy={busy} disabled={!Object.keys(changes).length && !quiet} onPress={save} testID="prefs-save" />
        <Divider />
        {prefs.data.events.map(e => <Card key={e.event} testID={'pref-' + e.event}>
          <Text style={{ fontWeight: '700', color: color.emerald950, marginBottom: 6 }}>{human(e.event)}</Text>
          {CHANNELS.map(([c, cl]) => <View key={c} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 }}>
            <Text style={{ width: 70, color: color.inkSoft, fontSize: 13 }}>{t[cl] as string}</Text>
            {MODES.filter(([m]) => c !== 'in_app' || m === 'immediate' || m === 'off').map(([m, ml]) =>
              <Chip key={m} testID={`pref-${e.event}-${c}-${m}`} label={t[ml] as string} active={mode(e.event, c, e.channels[c]) === m}
                onPress={() => setChanges(x => ({ ...x, [`${e.event}|${c}`]: m }))} />)}
          </View>)}
        </Card>)}
        <Button title={t.save} busy={busy} disabled={!Object.keys(changes).length && !quiet} onPress={save} testID="prefs-save-bottom" />
      </> : null}
    </Screen>
  );
}

export default withMember(NotificationSettings, false, true);
