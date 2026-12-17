import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen, H1, P, Card, Field, Button, LoadState, Notice, Row } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { errorText } from '../../../src/lib/errors';
import { day } from '../../../src/lib/format';
import { color } from '../../../src/theme';
import type { AgentList } from '../../../src/lib/types';

type Msg = { role: 'user' | 'assistant'; body: string };

// A conversation with one assistant. The member can see exactly what data it is given before asking, and every answer is a draft.
export default function AgentChat() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const { t, locale } = useI18n();
  const { business } = useSession();
  const list = useLoad(() => api<AgentList>('/v1/agents'), []);
  const chat = useLoad(() => api<{ messages: Msg[] }>(`/v1/agents/${key}/chat`).then(r => r.messages), [key]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ctx, setCtx] = useState<string | null>(null);
  const agent = list.data?.agents.find(a => a.key === key);
  // Apple 5.1.2(i): the member's recorded permission (website RR-57, /v1/agents/consent) comes before any question is sent to the AI provider.
  const consent = useLoad(() => api<{ given: boolean; changedAt: string | null; provider: string; text: string }>('/v1/agents/consent'), [], 'ai-consent');
  const ready = !!list.data && list.data.provider.enabled && list.data.provider.keyConfigured && !!agent?.enabled && !!consent.data?.given;
  const setConsent = async (given: boolean) => {
    setBusy('consent'); setErr(null);
    try { await api('/v1/agents/consent', { method: 'PUT', body: { given, source: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web' } }); consent.reload(); }
    catch (e) { setErr(errorText(e, t)); } finally { setBusy(null); }
  };
  const q = business ? `?businessId=${business.id}` : '';
  const send = async () => {
    setBusy('send'); setErr(null);
    const ask = text.trim();
    try {
      const r = await api<{ output: string | null }>(`/v1/agents/${key}/chat`, { body: { message: ask, businessId: business?.id }, timeoutMs: 120000 });
      chat.setData(m => [...(m ?? []), { role: 'user', body: ask }, ...(r.output ? [{ role: 'assistant' as const, body: r.output }] : [])]); setText('');
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(null); }
  };
  const clear = async () => {
    setBusy('clear'); setErr(null);
    try { await api(`/v1/agents/${key}/chat`, { method: 'DELETE' }); chat.setData([]); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(null); }
  };
  const data = async () => {
    if (ctx != null) { setCtx(null); return; }
    setBusy('ctx'); setErr(null);
    try { setCtx((await api<{ context: string }>(`/v1/agents/${key}/context${q}`)).context); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(null); }
  };
  return (
    <Screen testID="agent" refreshing={chat.loading} onRefresh={chat.reload} edges={['bottom']}>
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.data} />
      {agent ? <>
        <H1>{agent.name}</H1>
        <P muted>{agent.role}</P>
        {!ready ? <Notice testID="agent-off">{agent.enabled ? t.agentsOff : t.agentTurnedOff}</Notice> : null}
        {err ? <Notice tone="error" testID="agent-error">{err}</Notice> : null}
        {consent.data ? <Card testID="ai-consent">
          <P style={{ fontWeight: '700' }}>{t.aiPermission}</P>
          <P testID="ai-consent-text" style={{ fontSize: 14 }}>{consent.data.text}</P>
          <P muted testID="ai-consent-state" style={{ fontSize: 13 }}>{consent.data.given && consent.data.changedAt ? `${t.aiGivenOn} ${day(consent.data.changedAt, locale)}.` : t.aiNotGiven}</P>
          {consent.data.given ? <Button small kind="line" testID="ai-consent-withdraw" title={t.aiWithdraw} busy={busy === 'consent'} onPress={() => setConsent(false)} />
            : <Button small testID="ai-consent-give" title={t.aiGive} busy={busy === 'consent'} onPress={() => setConsent(true)} />}
        </Card> : null}
        <Button small kind="line" testID="agent-data" title={ctx != null ? t.hideData : t.showData} busy={busy === 'ctx'} onPress={data} />
        {ctx != null ? <Card testID="agent-context"><P selectable style={{ fontSize: 12 }}>{ctx}</P></Card> : null}
        {chat.data && !chat.data.length ? <P muted>{t.noChat}</P> : null}
        {chat.data?.map((m, i) => <View key={i} testID="agent-msg" style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%', marginVertical: 4, padding: 12, borderRadius: 14,
          backgroundColor: m.role === 'user' ? color.emerald900 : color.ivory200 }}>
          <P light={m.role === 'user'} selectable>{m.body}</P>
        </View>)}
        <Field label={t.askAgent} value={text} onChangeText={setText} multiline maxLength={8000} testID="agent-input" editable={ready} />
        <Row>
          <Button testID="agent-send" title={t.send} busy={busy === 'send'} disabled={!ready || !text.trim()} onPress={send} />
          {chat.data?.length ? <Button kind="line" testID="agent-clear" title={t.clearChat} busy={busy === 'clear'} onPress={clear} /> : null}
        </Row>
        <P muted style={{ fontSize: 13, marginTop: 12 }}>{t.agentDraft}</P>
      </> : null}
    </Screen>
  );
}
