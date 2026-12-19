import React, { useState } from 'react';
import { View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, H2, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../../src/components/ui';
import { SaveButton } from '../../../src/components/save';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { errorText } from '../../../src/lib/errors';
import { dateTime } from '../../../src/lib/format';
import { withMember } from '../../../src/components/membergate';

type Detail = { discussion: { id: string; category: string; title: string; body: string; author: string; locked: boolean; createdAt: string; community: string | null };
  replies: { id: string; body: string; author: string; createdAt: string }[] };

// One member discussion (GET /v1/network/discussions/:id) with its replies; members reply unless it is locked. A community forum topic
// (website RR-98) needs community membership to reply, and its moderators lock, unlock or remove the topic and remove replies.
function DiscussionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [body, setBody] = useState('');
  const { data, error, loading, offline, reload } = useLoad(() => api<Detail>(`/v1/network/discussions/${id}`), [id], `discussion-${id}`);
  const d = data?.discussion;
  const cm = useLoad(() => d?.community ? api<{ community: { id: string; slug: string; name: string; joined: boolean; canModerate: boolean } }>(`/v1/communities/${d.community}`).then(r => r.community) : Promise.resolve(null), [d?.community]);
  const com = cm.data;
  const moderate = async (path: string, body: Record<string, unknown>, text: string, leave = false) => {
    setMsg(null);
    try { await api(path, { body }); if (leave) { router.dismissTo(`/business/community/${com!.slug}`); return; } setMsg({ tone: 'ok', text }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const reply = async () => {
    setMsg(null);
    try { await api(`/v1/network/discussions/${id}/replies`, { body: { body: body.trim() } }); setBody(''); setMsg({ tone: 'ok', text: t.nwSaved }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Screen testID="discussion" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: d?.title ?? t.nwDiscussions }} />
      {msg ? <Notice tone={msg.tone} testID="disc-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {d ? <>
        {com ? <P style={{ fontSize: 13, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => router.push(`/business/community/${com.slug}`)} testID="disc-community">{`${t.cmBackForum}: ${com.name}`}</P>
          : <Eyebrow>{tx[`nwCat_${d.category}`] ?? d.category}</Eyebrow>}
        <H1>{d.title}</H1>
        <P muted style={{ fontSize: 13 }}>{`${d.author} · ${dateTime(d.createdAt, locale)}`}</P>
        <P>{d.body}</P>
        <Row><SaveButton kind="discussion" refId={d.id} testID="disc-save" onError={text => setMsg({ tone: 'error', text })} /></Row>
        <H2>{t.nwRespHeading}</H2>
        {data!.replies.length ? data!.replies.map(r => <Card key={r.id} testID="disc-reply">
          <P style={{ fontWeight: '700', fontSize: 14 }}>{r.author}</P>
          <P style={{ fontSize: 14 }}>{r.body}</P>
          <P muted style={{ fontSize: 12 }}>{dateTime(r.createdAt, locale)}</P>
          {com?.canModerate ? <Button small kind="line" title={t.cmRemoveReply} onPress={() => moderate(`/v1/communities/${com.id}/replies/${r.id}/remove`, {}, t.cmReplyRemoved)} testID="disc-reply-remove" /> : null}
        </Card>) : <P muted testID="disc-no-replies">{t.nwNoReplies}</P>}
        {d.locked ? <Notice testID="disc-locked">{t.nwLocked}</Notice> : d.community && com && !com.joined ? <Notice testID="disc-join">{t.cmJoinToReply}</Notice> : <Card testID="disc-reply-form">
          <Field label={t.nwYourReply} value={body} onChangeText={setBody} multiline maxLength={4000} testID="disc-reply-body" />
          <Button title={t.nwReply} disabled={!body.trim()} onPress={reply} testID="disc-reply-send" />
        </Card>}
        {com?.canModerate ? <View testID="disc-moderation" style={{ marginTop: 8 }}><Row>
          <Button small kind="line" title={d.locked ? t.cmUnlockTopic : t.cmLockTopic} onPress={() => moderate(`/v1/communities/${com.id}/discussions/${d.id}/moderate`, { action: d.locked ? 'unlock' : 'lock' }, t.cmSaved)} testID="disc-lock" />
          <Button small kind="danger" title={t.cmRemoveTopic} onPress={() => moderate(`/v1/communities/${com.id}/discussions/${d.id}/moderate`, { action: 'remove' }, t.cmSaved, true)} testID="disc-remove" />
        </Row></View> : null}
      </> : null}
    </Screen>
  );
}

export default withMember(DiscussionScreen, false);
