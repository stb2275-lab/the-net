import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { PageIntro } from '../../src/components/pageintro';
import { router } from 'expo-router';
import { Screen, H1, P, Chip, LoadState, Notice, Button, Row } from '../../src/components/ui';
import { PostCard, CreatePostButton } from '../../src/components/blocks';
import { api } from '../../src/lib/api';
import { usePaged, offsetPage } from '../../src/lib/usePaged';
import { cacheGet, cacheSet } from '../../src/lib/storage';
import { ApiError } from '../../src/lib/api';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import type { Post } from '../../src/lib/types';
import { SponsoredSlot } from '../../src/components/sponsored';
import { JoinTeaser } from '../../src/components/jointeaser';
import { fullAccess, PREVIEW } from '../../src/lib/viewer';

const FILTERS = ['all', 'following', 'local', 'opportunities', 'events', 'questions', 'spotlights', 'stories', 'trending'] as const;
const ANSWERED = ['all', 'waiting', 'answered'] as const;
type QCounts = { all: number; waiting: number; answered: number };

export default function SocialTab() {
  const { t } = useI18n();
  const { me } = useSession();
  const full = fullAccess(me);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [msg, setMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [offline, setOffline] = useState(false);
  // Website RR-142: the Questions and answers view, narrowed to waiting or answered questions, with live counts.
  const [answered, setAnswered] = useState<(typeof ANSWERED)[number]>('all');
  const [qCounts, setQCounts] = useState<QCounts | null>(null);
  // Website RR-143: the office's pinned announcements lead the All view (first page only); pinning itself stays on the website.
  const [pinned, setPinned] = useState<Post[]>([]);
  // First page is kept on the phone so the feed still shows, marked offline, without a connection.
  // Website RR-198: the API caps the feed for a caller without a paid membership and says whether more exist.
  const [previewMore, setPreviewMore] = useState(false);
  const page = async (c: number | null) => {
    try {
      const qs = filter === 'questions' ? `&answered=${answered}` : '';
      const r = await offsetPage((limit, offset) => api<{ posts: Post[]; pinned?: Post[]; questionCounts?: QCounts; preview?: { limit: number; more: boolean } }>(`/v1/social/feed?filter=${filter}${qs}&limit=${limit}&offset=${offset}`).then(x => { if (!offset) setPreviewMore(!!x.preview?.more); if (x.questionCounts) setQCounts(x.questionCounts); if (!offset) setPinned(x.pinned ?? []); return x.posts; }), c, 25);
      if (c == null && filter !== 'questions') { cacheSet('feed-' + filter, r.rows); setOffline(false); }
      return r;
    } catch (e) {
      const saved = c == null && e instanceof ApiError && e.status === 0 ? await cacheGet<Post[]>('feed-' + filter) : null;
      if (saved) { setOffline(true); return { rows: saved, next: null }; }
      throw e;
    }
  };
  const { rows: data, error, loading, reload, setRows: setData, hasMore, loadMore, loadingMore } = usePaged<Post>(page, [filter, answered, me?.user.id]);
  const label: Record<string, string> = { all: t.feedAll, following: t.feedFollowing, local: t.feedLocal, opportunities: t.feedOpportunities, events: t.feedEvents, questions: t.qaFilter, spotlights: t.feedSpotlights, stories: t.feedStories, trending: t.feedTrending };
  const patch = (id: string, f: (p: Post) => Post) => { setData(d => d ? d.map(p => p.id === id ? f(p) : p) : d); setPinned(xs => xs.map(p => p.id === id ? f(p) : p)); };
  const react = async (p: Post) => {
    setMsg(null);
    try { await api(`/v1/social/posts/${p.id}/react`, { body: { kind: p.myReaction ? null : 'like' } });
      patch(p.id, x => ({ ...x, myReaction: x.myReaction ? null : 'like', counts: { ...x.counts, reactions: x.counts.reactions + (x.myReaction ? -1 : 1) } })); }
    catch (e) { setMsg(errorText(e, t)); }
  };
  const save = async (p: Post) => {
    setMsg(null);
    try { await api(`/v1/social/posts/${p.id}/save`, { body: { saved: !p.saved } }); patch(p.id, x => ({ ...x, saved: !x.saved })); }
    catch (e) { setMsg(errorText(e, t)); }
  };
  // Mute an author or a business (POST /v1/social/mute, the same as the website feed); their posts leave the feed now and on every later load.
  const mute = async (p: Post, type: 'user' | 'business') => {
    setMsg(null); setMuted(false);
    const key = type === 'user' ? p.author.id : p.business!.id;
    try { await api('/v1/social/mute', { body: { targetType: type, targetKey: key, mute: true } });
      setData(d => d ? d.filter(x => type === 'user' ? x.author.id !== key : x.business?.id !== key) : d); setMuted(true); }
    catch (e) { setMsg(errorText(e, t)); }
  };
  return (
    <View style={{ flex: 1 }}>
      <Screen testID="feed" refreshing={loading} onRefresh={reload}>
        <H1>{t.tabSocial}</H1>
        <PageIntro k="feed" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }} contentContainerStyle={{ gap: 8 }}>
          {FILTERS.filter(f => me || f === 'all' || f === 'trending' || f === 'spotlights' || f === 'stories').map(f => <Chip key={f} testID={'filter-' + f} label={label[f]!} active={filter === f} onPress={() => setFilter(f)} />)}
        </ScrollView>
        {filter === 'questions' ? <View testID="question-filters" style={{ marginBottom: 12 }}>
          <Row>{ANSWERED.map(k => <Chip key={k} testID={'qfilter-' + k} label={`${{ all: t.qaAll, waiting: t.qaWaiting, answered: t.qaAnswered }[k]}${qCounts ? ` (${qCounts[k]})` : ''}`} active={answered === k} onPress={() => setAnswered(k)} />)}</Row>
          <Button small kind="gold" testID="question-ask" title={t.qaAsk} onPress={() => router.push('/compose?kind=question')} />
        </View> : null}
        {msg ? <Notice tone="error">{msg}</Notice> : null}
        {muted ? <Notice tone="ok" testID="feed-muted">{t.mutedNotice}</Notice> : null}
        <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
        {filter === 'all' && pinned.length ? <View testID="pinned-posts">{pinned.map(p => <PostCard key={p.id} p={p} count onReact={me ? () => react(p) : undefined} onSave={me ? () => save(p) : undefined} />)}</View> : null}
        {data && !data.length && !(filter === 'all' && pinned.length) ? <P muted>{t.noPosts}</P> : null}
        {data?.slice(0, full ? undefined : PREVIEW.posts).map(p => <PostCard key={p.id} p={p} count onReact={me ? () => react(p) : undefined} onSave={me ? () => save(p) : undefined} onMute={me ? type => mute(p, type) : undefined} />)}
        {!full && data && (data.length > PREVIEW.posts || hasMore || previewMore) ? <JoinTeaser title={t.jtPostsTitle} body={t.jtPostsBody} /> : null}
        {full && hasMore ? <Button testID="feed-more" kind="line" title={t.loadMore} busy={loadingMore} onPress={loadMore} /> : null}
      <SponsoredSlot slot="feed" />
      </Screen>
      {me ? <CreatePostButton /> : null}
    </View>
  );
}
