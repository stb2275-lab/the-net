import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Screen, H1, P, Chip, LoadState, Notice, Button } from '../../src/components/ui';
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

const FILTERS = ['all', 'following', 'local', 'opportunities', 'events', 'spotlights', 'stories', 'trending'] as const;

export default function SocialTab() {
  const { t } = useI18n();
  const { me } = useSession();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [msg, setMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [offline, setOffline] = useState(false);
  // First page is kept on the phone so the feed still shows, marked offline, without a connection.
  const page = async (c: number | null) => {
    try {
      const r = await offsetPage((limit, offset) => api<{ posts: Post[] }>(`/v1/social/feed?filter=${filter}&limit=${limit}&offset=${offset}`).then(x => x.posts), c, 25);
      if (c == null) { cacheSet('feed-' + filter, r.rows); setOffline(false); }
      return r;
    } catch (e) {
      const saved = c == null && e instanceof ApiError && e.status === 0 ? await cacheGet<Post[]>('feed-' + filter) : null;
      if (saved) { setOffline(true); return { rows: saved, next: null }; }
      throw e;
    }
  };
  const { rows: data, error, loading, reload, setRows: setData, hasMore, loadMore, loadingMore } = usePaged<Post>(page, [filter, me?.user.id]);
  const label: Record<string, string> = { all: t.feedAll, following: t.feedFollowing, local: t.feedLocal, opportunities: t.feedOpportunities, events: t.feedEvents, spotlights: t.feedSpotlights, stories: t.feedStories, trending: t.feedTrending };
  const patch = (id: string, f: (p: Post) => Post) => setData(d => d ? d.map(p => p.id === id ? f(p) : p) : d);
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
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }} contentContainerStyle={{ gap: 8 }}>
          {FILTERS.filter(f => me || f === 'all' || f === 'trending' || f === 'spotlights' || f === 'stories').map(f => <Chip key={f} testID={'filter-' + f} label={label[f]!} active={filter === f} onPress={() => setFilter(f)} />)}
        </ScrollView>
        {msg ? <Notice tone="error">{msg}</Notice> : null}
        {muted ? <Notice tone="ok" testID="feed-muted">{t.mutedNotice}</Notice> : null}
        <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
        {data && !data.length ? <P muted>{t.noPosts}</P> : null}
        {data?.map(p => <PostCard key={p.id} p={p} count onReact={me ? () => react(p) : undefined} onSave={me ? () => save(p) : undefined} onMute={me ? type => mute(p, type) : undefined} />)}
        {hasMore ? <Button testID="feed-more" kind="line" title={t.loadMore} busy={loadingMore} onPress={loadMore} /> : null}
      <SponsoredSlot slot="feed" />
      </Screen>
      {me ? <CreatePostButton /> : null}
    </View>
  );
}
