import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Field, Button, LoadState, Notice, Card, Row } from '../../../src/components/ui';
import { PostCard } from '../../../src/components/blocks';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { errorText } from '../../../src/lib/errors';
import { dateTime } from '../../../src/lib/format';
import type { Post } from '../../../src/lib/types';
import { Text } from 'react-native';

type C = { id: string; parentId: string | null; body: string | null; createdAt: string; author: { id: string; name: string } };

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [body, setBody] = useState('');
  const [parent, setParent] = useState<C | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [held, setHeld] = useState(false);
  const { data, error, loading, reload } = useLoad(async () => {
    const [p, c] = await Promise.all([api<{ post: Post }>(`/v1/social/posts/${id}`), api<{ comments: C[] }>(`/v1/social/posts/${id}/comments`)]);
    return { post: p.post, comments: c.comments };
  }, [id, me?.user.id]);
  const send = async () => {
    setErr(null);
    setHeld(false);
    try {
      const r = await api<{ status?: string }>(`/v1/social/posts/${id}/comments`, { body: { body: body.trim(), ...(parent ? { parentId: parent.id } : {}) } });
      setBody(''); setParent(null); setHeld(r.status === 'held_for_review'); reload();
    } catch (e) { setErr(errorText(e, t)); }
  };
  return (
    <Screen testID="post" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data ? <>
        <PostCard p={data.post} count={data.post.status === undefined || data.post.status === 'published'} />
        {[...data.comments.filter(c => !c.parentId || !data.comments.some(x => x.id === c.parentId)), ].map(c => <React.Fragment key={c.id}>
          {[c, ...data.comments.filter(x => x.parentId === c.id)].map(x => <Card key={x.id} testID={x.parentId ? 'comment-reply' : 'comment'} style={x.parentId ? { marginLeft: 24 } : undefined}>
            <Text style={{ fontWeight: '700' }}>{x.author.name}</Text><P muted style={{ fontSize: 12 }}>{dateTime(x.createdAt, locale)}</P><P>{x.body ?? ''}</P>
            <Row>
              {me && !x.parentId ? <P muted style={{ fontSize: 13 }} testID="comment-reply-start" accessibilityRole="button" onPress={() => setParent(x)}>{t.replyComment}</P> : null}
              {me && me.user.id !== x.author.id ? <P muted style={{ fontSize: 13 }} testID="comment-report" accessibilityRole="button"
                onPress={() => router.push({ pathname: '/report', params: { type: 'comment', id: x.id, userId: x.author.id, name: x.author.name } })}>{t.report}</P> : null}
            </Row>
          </Card>)}
        </React.Fragment>)}
        {parent ? <P muted testID="replying-to" onPress={() => setParent(null)}>{t.replyingTo} {parent.author.name} · {t.cancel}</P> : null}
        {err ? <Notice tone="error" testID="comment-error">{err}</Notice> : null}
        {held ? <Notice testID="comment-held">{t.commentHeld}</Notice> : null}
        {me ? <><Field label={t.writeComment} value={body} onChangeText={setBody} multiline testID="comment-body" /><Button title={t.comment} disabled={!body.trim()} onPress={send} testID="comment-send" /></> : null}
      </> : null}
    </Screen>
  );
}
