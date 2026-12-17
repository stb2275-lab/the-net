import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Field, Button, LoadState, Notice, Card } from '../../../src/components/ui';
import { PostCard } from '../../../src/components/blocks';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { errorText } from '../../../src/lib/errors';
import { dateTime } from '../../../src/lib/format';
import type { Post } from '../../../src/lib/types';
import { Text } from 'react-native';

type C = { id: string; body: string | null; createdAt: string; author: { id: string; name: string } };

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [body, setBody] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const { data, error, loading, reload } = useLoad(async () => {
    const [p, c] = await Promise.all([api<{ post: Post }>(`/v1/social/posts/${id}`), api<{ comments: C[] }>(`/v1/social/posts/${id}/comments`)]);
    return { post: p.post, comments: c.comments };
  }, [id, me?.user.id]);
  const send = async () => {
    setErr(null);
    try { await api(`/v1/social/posts/${id}/comments`, { body: { body: body.trim() } }); setBody(''); reload(); } catch (e) { setErr(errorText(e, t)); }
  };
  return (
    <Screen testID="post" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? <>
        <PostCard p={data.post} />
        {data.comments.map(c => <Card key={c.id}><Text style={{ fontWeight: '700' }}>{c.author.name}</Text><P muted style={{ fontSize: 12 }}>{dateTime(c.createdAt, locale)}</P><P>{c.body ?? ''}</P>
          {me && me.user.id !== c.author.id ? <P muted style={{ fontSize: 13 }} testID="comment-report" accessibilityRole="button"
            onPress={() => router.push({ pathname: '/report', params: { type: 'comment', id: c.id, userId: c.author.id, name: c.author.name } })}>{t.report}</P> : null}</Card>)}
        {err ? <Notice tone="error">{err}</Notice> : null}
        {me ? <><Field label={t.writeComment} value={body} onChangeText={setBody} multiline testID="comment-body" /><Button title={t.comment} disabled={!body.trim()} onPress={send} testID="comment-send" /></> : null}
      </> : null}
    </Screen>
  );
}
