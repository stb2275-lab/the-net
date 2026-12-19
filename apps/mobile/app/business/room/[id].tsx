import React, { useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, H2, LoadState, Card, Button, Field, Notice, ListItem } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { errorText } from '../../../src/lib/errors';
import { dateTime } from '../../../src/lib/format';
import { RoomPlans } from '../../../src/components/roomplans';
import { withMember } from '../../../src/components/membergate';

type Detail = { room: { id: string; name: string; kind: string; description: string | null };
  members: { name: string; business: string | null; slug: string | null; role: string }[]; posts: { id: string; author: string; body: string | null; createdAt: string }[] };

// One collaboration room (GET /v1/spotlight/rooms/:id). Only room members can read it; posts are stored encrypted.
function RoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [body, setBody] = useState('');
  const { data, error, loading, offline, reload } = useLoad(() => api<Detail>(`/v1/spotlight/rooms/${id}`), [id], `room-${id}`);
  const post = async () => {
    setMsg(null);
    try { await api(`/v1/spotlight/rooms/${id}/posts`, { body: { body: body.trim() } }); setBody(''); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const leave = async () => {
    setMsg(null);
    try { await api(`/v1/spotlight/rooms/${id}/join`, { body: { leave: true } }); router.replace('/business/rooms'); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const r = data?.room;
  return (
    <Screen testID="room" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: r?.name ?? t.rmTitle }} />
      <P muted style={{ fontSize: 13 }}>{t.rmRoomNote}</P>
      {msg ? <Notice tone={msg.tone} testID="room-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {r ? <>
        <H1>{r.name}</H1>
        {r.description ? <P muted>{r.description}</P> : null}
        {data!.posts.length ? data!.posts.map(p => <Card key={p.id} testID="room-post">
          <P style={{ fontWeight: '700', fontSize: 14 }}>{p.author}</P>
          <P style={{ fontSize: 14 }}>{p.body ?? ''}</P>
          <P muted style={{ fontSize: 12 }}>{dateTime(p.createdAt, locale)}</P>
        </Card>) : <P muted testID="room-no-posts">{t.rmNoPosts}</P>}
        <Card testID="room-post-form">
          <Field label={t.rmPostLbl} value={body} onChangeText={setBody} multiline maxLength={4000} testID="room-post-body" />
          <Button title={t.rmPost} disabled={!body.trim()} onPress={post} testID="room-post-send" />
        </Card>
        <RoomPlans key={id} room={id} />
        <RoomBoards room={id} />
        <H2>{t.rmMembersH}</H2>
        {data!.members.map((m, i) => <Card key={i} testID="room-member">
          <P style={{ fontWeight: '700', fontSize: 14 }}>{m.name}</P>
          <P muted style={{ fontSize: 13 }}>{[m.business, tx[`rmRole_${m.role}`] ?? m.role].filter(Boolean).join(' · ')}</P>
        </Card>)}
        <Button kind="line" title={t.rmLeave} onPress={leave} testID="room-leave" />
      </> : null}
    </Screen>
  );
}

// Website RR-169 (audit N-08): the room's own whiteboards sit inside the room. New boards start from the Whiteboard screen.
function RoomBoards({ room }: { room: string }) {
  const { t } = useI18n();
  const wb = useLoad(() => api<{ boards: { id: string; title: string; roomId: string | null; notes: number }[] }>('/v1/ecosystem/whiteboards').then(r => r.boards.filter(b => b.roomId === room)), [room], `room-boards-${room}`);
  return <Card testID="room-boards">
    <H2>{t.rbTitle}</H2>
    {wb.data ? (wb.data.length ? wb.data.map(b => <ListItem key={b.id} testID="room-board" title={b.title} subtitle={`${b.notes} ${t.wbNotes}`} onPress={() => router.push({ pathname: '/business/whiteboard', params: { id: b.id } })} />)
      : <P muted testID="room-boards-none">{t.rbNone}</P>) : null}
    <P style={{ fontSize: 13 }} testID="room-boards-start">{t.rbStart}</P>
    <Button small kind="line" title={t.wbTitle} onPress={() => router.push('/business/whiteboard')} testID="room-boards-open" />
  </Card>;
}

export default withMember(RoomScreen, false);
