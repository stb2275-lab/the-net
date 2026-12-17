import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Screen, Field, Button, LoadState, Notice } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime } from '../../src/lib/format';
import { color } from '../../src/theme';

type M = { id: string; senderId: string; body: string | null; createdAt: string; deleted: boolean };

export default function Conversation() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => api<{ messages: M[] }>(`/v1/messages/conversations/${id}/messages?limit=100`).then(r => r.messages), [id]);
  const send = async () => {
    setBusy(true); setErr(null);
    try { await api(`/v1/messages/conversations/${id}/messages`, { body: { body: body.trim() } }); setBody(''); await reload(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };
  return (
    <Screen testID="conversation" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: title || t.messagesTitle }} />
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data?.map(m => {
        const mine = m.senderId === me?.user.id;
        return <View key={m.id} testID="message-bubble" style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%', backgroundColor: mine ? color.emerald900 : color.ivory50, borderColor: color.line, borderWidth: mine ? 0 : 1, borderRadius: 14, padding: 12, marginBottom: 8 }}>
          <Text style={{ color: mine ? color.ivory50 : color.ink, fontSize: 15 }}>{m.body ?? ''}</Text>
          <Text style={{ color: mine ? color.gold300 : color.inkSoft, fontSize: 11, marginTop: 4 }}>{dateTime(m.createdAt, locale)}</Text>
        </View>;
      })}
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Field label={t.typeMessage} value={body} onChangeText={setBody} multiline testID="message-body" />
      <Button title={t.send} busy={busy} disabled={!body.trim()} onPress={send} testID="message-send" />
    </Screen>
  );
}
