import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Field, Button, LoadState, Notice, Card, Row } from '../../../src/components/ui';
import { color } from '../../../src/theme';
import { PostCard } from '../../../src/components/blocks';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { errorText } from '../../../src/lib/errors';
import { dateTime } from '../../../src/lib/format';
import type { Post } from '../../../src/lib/types';
import { Linking } from 'react-native';
import { ApiError } from '../../../src/lib/api';
import { WEB_URL } from '../../../src/lib/config';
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
  const [marked, setMarked] = useState<string | null>(null);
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
  // Website RR-142: on a question the member who asked marks another member's answer, moves the mark or takes it off.
  const mark = async (commentId: string | null) => {
    setErr(null); setMarked(null);
    try { await api(`/v1/social/posts/${id}/answer`, { body: { commentId } }); setMarked(commentId ? t.qaMarkedOk : t.qaUnmarkedOk); reload(); }
    catch (e) { setErr(errorText(e, t)); }
  };
  const q = data?.post.question ?? null;
  const asker = !!me && !!data && me.user.id === data.post.author.id && data.post.status === 'published';
  const tops = data ? data.comments.filter(c => !c.parentId || !data.comments.some(x => x.id === c.parentId)) : [];
  const ordered = q?.answerId ? [...tops.filter(c => c.id === q.answerId), ...tops.filter(c => c.id !== q.answerId)] : tops;
  return (
    <Screen testID="post" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      {/* Website RR-213 (click test P2-W04): a visitor who opens a members-only post is asked to sign in or join. */}
      {!me && error instanceof ApiError && (error.status === 404 || error.status === 403) ? <Card testID="post-members-only">
        <H2>{t.pmTitle}</H2>
        <P>{t.pmLine}</P>
        <Row>
          <Button small title={t.pmSignIn} onPress={() => router.push('/sign-in')} testID="post-sign-in" />
          <Button small kind="line" title={t.pmJoin} onPress={() => Linking.openURL(`${WEB_URL}/join`)} testID="post-join" />
        </Row>
      </Card> : <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />}
      {data ? <>
        <PostCard p={data.post} count={data.post.status === undefined || data.post.status === 'published'} />
        {q ? <H2>{t.qaAnswersTitle}</H2> : null}
        {q && !ordered.length ? <P muted testID="no-answers">{t.qaNoAnswers}</P> : null}
        {ordered.map(c => <React.Fragment key={c.id}>
          {[c, ...data.comments.filter(x => x.parentId === c.id)].map(x => <Card key={x.id} testID={x.parentId ? 'comment-reply' : q ? 'answer' : 'comment'} style={x.parentId ? { marginLeft: 24 } : undefined}>
            <Text style={{ fontWeight: '700' }}>{x.author.name}</Text>{q && x.id === q.answerId ? <P testID="marked-answer" style={{ fontSize: 13, fontWeight: '700', color: color.gold700 }}>{t.qaMarked}</P> : null}<P muted style={{ fontSize: 12 }}>{dateTime(x.createdAt, locale)}</P><P>{x.body ?? ''}</P>
            <Row>
              {me && !x.parentId ? <P muted style={{ fontSize: 13 }} testID="comment-reply-start" accessibilityRole="button" onPress={() => setParent(x)}>{t.replyComment}</P> : null}
              {me && me.user.id !== x.author.id ? <P muted style={{ fontSize: 13 }} testID="comment-report" accessibilityRole="button"
                onPress={() => router.push({ pathname: '/report', params: { type: 'comment', id: x.id, userId: x.author.id, name: x.author.name } })}>{t.report}</P> : null}
              {q && asker && !x.parentId && x.body && x.author.id !== me!.user.id ? (x.id === q.answerId
                ? <Button small kind="line" testID="answer-unmark" title={t.qaUnmark} onPress={() => mark(null)} />
                : <Button small kind="gold" testID="answer-mark" title={t.qaMark} onPress={() => mark(x.id)} />) : null}
            </Row>
          </Card>)}
        </React.Fragment>)}
        {parent ? <P muted testID="replying-to" onPress={() => setParent(null)}>{t.replyingTo} {parent.author.name} · {t.cancel}</P> : null}
        {err ? <Notice tone="error" testID="comment-error">{err}</Notice> : null}
        {held ? <Notice testID="comment-held">{t.commentHeld}</Notice> : null}
        {marked ? <Notice tone="ok" testID="answer-msg">{marked}</Notice> : null}
        {me ? <><Field label={q && !parent ? t.qaYourAnswer : t.writeComment} value={body} onChangeText={setBody} multiline testID="comment-body" /><Button title={q && !parent ? t.qaPost : t.comment} disabled={!body.trim()} onPress={send} testID="comment-send" /></> : null}
      </> : null}
    </Screen>
  );
}
