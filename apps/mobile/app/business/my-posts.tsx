import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { dateTime, zonedIso } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Post = { id: string; body: string; locale: 'en' | 'es'; status: string; visibility: 'public' | 'members'; publishedAt: string | null; scheduledAt: string | null; editedAt: string | null;
  mediaAssetIds: string[]; counts: { reactions: number; comments: number; reposts: number }; category: { name: string } | null; removedReason: string | null; canEdit: boolean };
type Status = 'all' | 'published' | 'draft' | 'scheduled' | 'removed';
const STATUSES: Status[] = ['all', 'published', 'draft', 'scheduled', 'removed'];
const HELD = 'Held for review';

/** A saved time as Central date and time fields, so editing a scheduled post starts from its own time. */
function central(iso: string) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso));
  const g = (k: string) => p.find(x => x.type === k)?.value ?? '';
  return { d: `${g('year')}-${g('month')}-${g('day')}`, h: `${g('hour')}:${g('minute')}` };
}

// My posts, the same list as the website's /portal/feed/manage (GET /v1/social/posts/mine, PUT and DELETE /v1/social/posts/:id).
function MyPosts() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const q = useLocalSearchParams<{ status?: string }>();
  const [status, setStatus] = useState<Status>(STATUSES.includes(q.status as Status) ? q.status as Status : 'all');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string; visibility: 'public' | 'members'; d: string; h: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const { data, error, loading, offline, reload } = useLoad(() => api<{ posts: Post[] }>(`/v1/social/posts/mine?status=${status}&limit=50`).then(r => r.posts), [status], `my-posts-${status}`);
  const put = async (p: Post, body: Record<string, unknown>) => {
    setMsg(null);
    try {
      const r = await api<{ status: string }>(`/v1/social/posts/${p.id}`, { method: 'PUT', body: { locale: p.locale, ...body } });
      setEditing(null); setMsg({ tone: 'ok', text: r.status === 'held_for_review' ? t.mpHeldSaved : t.mpSaved }); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const save = (p: Post) => {
    const e = editing!;
    const action = p.status === 'scheduled' ? 'schedule' : p.status === 'draft' ? 'draft' : 'publish';
    return put(p, { body: e.body, visibility: e.visibility, action, ...(action === 'schedule' ? { scheduledAt: new Date(zonedIso(e.d, e.h)!).toISOString() } : {}) });
  };
  const remove = (p: Post) => async () => {
    setMsg(null);
    try { await api(`/v1/social/posts/${p.id}`, { method: 'DELETE' }); setRemoving(null); setMsg({ tone: 'ok', text: t.mpSaved }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Screen testID="my-posts" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.mpNote}</P>
      <Row style={{ marginBottom: 8 }}>{STATUSES.map(k => <Chip key={k} label={tx[`mpSt_${k}`]!} active={status === k} onPress={() => { setMsg(null); setEditing(null); setStatus(k); }} testID={`my-posts-${k}`} />)}</Row>
      {msg ? <Notice tone={msg.tone} testID="my-posts-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.length ? <P muted testID="my-posts-none">{t.mpNone}</P> : null}
      {data?.map(p => {
        const when = p.status === 'scheduled' && p.scheduledAt ? `${t.mpScheduledFor} ${dateTime(p.scheduledAt, locale)}` : p.publishedAt ? dateTime(p.publishedAt, locale) : t.mpNotPublished;
        const ed = editing?.id === p.id ? editing : null;
        const schedOk = p.status !== 'scheduled' || (ed && zonedIso(ed.d, ed.h) && new Date(zonedIso(ed.d, ed.h)!).getTime() > Date.now());
        return <Card key={p.id} testID="my-post">
          <Eyebrow>{[tx[`mpOne_${p.status}`] ?? p.status, p.visibility === 'public' ? t.mpEveryone : t.mpMembers, when, p.editedAt ? t.mpEdited : '', p.category?.name ?? ''].filter(Boolean).join(' · ')}</Eyebrow>
          {p.status === 'removed' && p.removedReason ? <P style={{ fontSize: 13 }} testID="my-post-removed">{p.removedReason.startsWith(HELD) ? t.mpHeld : `${t.mpRemovedFor} ${p.removedReason}`}</P> : null}
          {ed ? <>
            <Field label={t.mpPost} value={ed.body} onChangeText={v => setEditing({ ...ed, body: v })} multiline maxLength={3000} testID="my-post-body" />
            <P muted style={{ fontSize: 13 }}>{t.mpWho}</P>
            <Row style={{ marginBottom: 6 }}>
              <Chip label={t.mpMembers} active={ed.visibility === 'members'} onPress={() => setEditing({ ...ed, visibility: 'members' })} testID="my-post-vis-members" />
              <Chip label={t.mpEveryone} active={ed.visibility === 'public'} onPress={() => setEditing({ ...ed, visibility: 'public' })} testID="my-post-vis-public" />
            </Row>
            {p.status === 'scheduled' ? <Row>
              <Field label={t.mpSchedDate} value={ed.d} onChangeText={v => setEditing({ ...ed, d: v })} maxLength={10} testID="my-post-date" />
              <Field label={t.mpSchedTime} value={ed.h} onChangeText={v => setEditing({ ...ed, h: v })} maxLength={5} testID="my-post-time" />
            </Row> : null}
            <Row>
              <Button small title={t.mpSave} disabled={!ed.body.trim() || !schedOk} onPress={() => save(p)} testID="my-post-save" />
              <Button small kind="line" title={t.mpCancel} onPress={() => setEditing(null)} testID="my-post-cancel" />
            </Row>
          </> : <P style={{ fontSize: 14 }} testID="my-post-text">{p.body}</P>}
          {p.mediaAssetIds.length ? <P muted style={{ fontSize: 13 }}>{p.mediaAssetIds.length === 1 ? t.mpPhoto : `${p.mediaAssetIds.length} ${t.mpPhotos}`}</P> : null}
          {p.status === 'published' ? <P muted style={{ fontSize: 13 }} testID="my-post-counts">{`${p.counts.reactions} ${t.mpLikes} · ${p.counts.comments} ${t.mpComments} · ${p.counts.reposts} ${t.mpReposts}`}</P> : null}
          {!ed ? <Row>
            {p.status === 'published' ? <Button small kind="line" title={t.mpView} onPress={() => router.push(`/social/p/${p.id}`)} testID="my-post-view" /> : null}
            {p.canEdit ? <Button small kind="line" title={t.mpEdit} onPress={() => { const c = p.scheduledAt ? central(p.scheduledAt) : { d: '', h: '' }; setEditing({ id: p.id, body: p.body, visibility: p.visibility, ...c }); }} testID="my-post-edit" /> : null}
            {p.status === 'draft' || p.status === 'scheduled' ? <Button small title={t.mpPublishNow} onPress={() => put(p, { body: p.body, visibility: p.visibility, action: 'publish' })} testID="my-post-publish" /> : null}
            {removing !== p.id ? <Button small kind="line" title={t.mpRemove} onPress={() => setRemoving(p.id)} testID="my-post-remove" /> : null}
          </Row> : null}
          {!ed && removing === p.id ? <Card testID="my-post-remove-confirm">
            <P style={{ fontSize: 14 }}>{t.mpRemoveConfirm}</P>
            <Row>
              <Button small kind="dark" title={t.mpRemoveBtn} onPress={remove(p)} testID="my-post-remove-yes" />
              <Button small kind="line" title={t.mpCancel} onPress={() => setRemoving(null)} testID="my-post-remove-no" />
            </Row>
          </Card> : null}
        </Card>;
      })}
    </Screen>
  );
}

export default withMember(MyPosts, false);
