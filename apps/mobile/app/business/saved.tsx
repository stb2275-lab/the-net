import React, { useState } from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Screen, P, H2, Row, LoadState, Card, Button, Notice } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { WEB_URL } from '../../src/lib/config';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime, day } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Saved = { items: { kind: string; refId: string; title: string; href: string | null; note: string | null; savedAt: string; startsAt: string | null }[];
  listings: { id: string; name: string; kind: string; business: string; slug: string; savedAt: string }[];
  posts: { id: string; body: string; kind: string; by: string; savedAt: string }[] };

// The member's private Saved list, the same records as the website's /portal/saved (GET /v1/ecosystem/saved). Businesses, events and posts open
// their screens in the app; jobs, resources, exchange posts, discussions and courses open on the website, where those pages live.
function SavedScreen() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [msg, setMsg] = useState<string | null>(null);
  const { data, error, loading, offline, reload } = useLoad(() => api<Saved>('/v1/ecosystem/saved'), [me?.user.id], `saved-${me?.user.id}`);
  const remove = (f: () => Promise<unknown>) => async () => { setMsg(null); try { await f(); reload(); } catch (e) { setMsg(errorText(e, t)); } };
  const open = (i: Saved['items'][number]) => {
    if (i.kind === 'business' && i.href) return router.push(i.href);
    if (i.kind === 'event') return router.push(`/events/${i.refId}`);
    if (i.kind === 'discussion') return router.push(`/business/discussion/${i.refId}`);
    if (i.kind === 'exchange') return router.push(`/business/exchange/${i.refId}`);
    if (i.kind === 'job') return router.push('/business/network?tab=jobs');
    if (i.kind === 'resource') return router.push('/business/network?tab=resources');
    if (i.kind === 'course') return router.push(`/business/course/${i.refId}`);
    if (i.href) return Linking.openURL(WEB_URL + i.href);
  };
  const kindName = (k: string) => (t as unknown as Record<string, string>)[`svKind_${k}`] ?? k;
  const total = data ? data.items.length + data.listings.length + data.posts.length : 0;
  return (
    <Screen testID="saved" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.svNote}</P>
      {msg ? <Notice tone="error" testID="saved-msg">{msg}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !total ? <P muted testID="saved-empty">{t.svEmpty}</P> : null}
      {data?.items.length ? <><H2>{t.svItems}</H2>{data.items.map(i => <Card key={i.kind + i.refId} testID="saved-item" onPress={() => open(i)} label={i.title}>
        <P muted style={{ fontSize: 12 }}>{kindName(i.kind)}</P>
        <P style={{ fontWeight: '700' }}>{i.title}</P>
        <P muted style={{ fontSize: 13 }}>{`${i.startsAt ? `${dateTime(i.startsAt, locale)} · ` : ''}${t.svSavedOn} ${day(i.savedAt, locale)}${i.note ? ` · ${i.note}` : ''}`}</P>
        <Row>
          {!['business', 'event', 'discussion', 'exchange', 'job', 'resource', 'course'].includes(i.kind) && i.href ? <Button small kind="line" title={t.svOnWebsite} onPress={() => Linking.openURL(WEB_URL + i.href)} /> : null}
          <Button small kind="line" title={t.remove} onPress={remove(() => api('/v1/ecosystem/saved', { body: { kind: i.kind, refId: i.refId, saved: false } }))} testID="saved-item-remove" />
        </Row>
      </Card>)}</> : null}
      {data?.listings.length ? <><H2>{t.svListings}</H2>{data.listings.map(l => <Card key={l.id} testID="saved-listing">
        <P style={{ fontWeight: '700' }}>{l.name}</P>
        <P muted style={{ fontSize: 13 }}>{`${l.business} · ${t.svSavedOn} ${day(l.savedAt, locale)}`}</P>
        <Row>
          <Button small kind="line" title={t.svViewBusiness} onPress={() => router.push(`/m/${l.slug}`)} testID="saved-listing-open" />
          <Button small kind="line" title={t.remove} onPress={remove(() => api(`/v1/listings/${l.id}/save`, { body: { saved: false } }))} testID="saved-listing-remove" />
        </Row>
      </Card>)}</> : null}
      {data?.posts.length ? <><H2>{t.svPosts}</H2>{data.posts.map(p => <Card key={p.id} testID="saved-post" onPress={() => router.push(`/social/p/${p.id}`)} label={p.by}>
        <P style={{ fontWeight: '700' }}>{p.by}</P>
        <P>{p.body.slice(0, 220)}</P>
        <P muted style={{ fontSize: 13 }}>{`${t.svSavedOn} ${day(p.savedAt, locale)}`}</P>
        <Button small kind="line" title={t.remove} onPress={remove(() => api(`/v1/social/posts/${p.id}/save`, { body: { saved: false } }))} testID="saved-post-remove" />
      </Card>)}</> : null}
    </Screen>
  );
}

export default withMember(SavedScreen, false);
