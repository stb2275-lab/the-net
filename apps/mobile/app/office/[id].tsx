import React, { useState } from 'react';
import { Text } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, H1, P, Card, Field, Button, LoadState, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { withMember } from '../../src/components/membergate';
import { errorText } from '../../src/lib/errors';
import { dateTime } from '../../src/lib/format';
import { color } from '../../src/theme';

type Thread = { message: { id: string; subject: string; body: string; sentAt: string }; replies: { id: string; fromMe: boolean; body: string; createdAt: string }[] };

function OfficeThread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(() => api<Thread>(`/v1/admin-messages/inbox/${id}`), [id, me?.user.id]);
  const run = (f: () => Promise<unknown>) => async () => { setErr(null); setBusy(true); try { await f(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); } };
  return (
    <Screen testID="office-thread" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? <>
        <Eyebrow>{t.officeFrom}</Eyebrow>
        <H1>{data.message.subject}</H1>
        <P muted style={{ fontSize: 12 }}>{dateTime(data.message.sentAt, locale)}</P>
        <Card><P testID="office-body">{data.message.body}</P></Card>
        {data.replies.map(r => <Card key={r.id} testID="office-reply" style={r.fromMe ? { backgroundColor: color.ivory200 } : undefined}>
          <Text style={{ fontWeight: '700', color: color.emerald950 }}>{r.fromMe ? t.you : t.officeName}</Text>
          <P muted style={{ fontSize: 12 }}>{dateTime(r.createdAt, locale)}</P>
          <P>{r.body}</P>
        </Card>)}
        <Field label={t.officeReply} value={body} onChangeText={setBody} multiline maxLength={5000} testID="office-reply-body" />
        <Button title={t.send} disabled={!body.trim()} busy={busy} testID="office-reply-send"
          onPress={run(async () => { await api(`/v1/admin-messages/inbox/${id}/reply`, { body: { body: body.trim() } }); setBody(''); reload(); })} />
        <Button kind="line" title={t.archive} testID="office-archive"
          onPress={run(async () => { await api(`/v1/admin-messages/inbox/${id}/archive`, { body: { archived: true } }); router.back(); })} />
        {err ? <Notice tone="error">{err}</Notice> : null}
      </> : null}
    </Screen>
  );
}

// Click test P2-M02: signed out, the office inbox asks the visitor to sign in like the My Business screens, without calling the inbox.
export default withMember(OfficeThread, false);
