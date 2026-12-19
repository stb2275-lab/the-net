import React, { useEffect } from 'react';
import { Image, Linking, Pressable, Share, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Card, Eyebrow, H2, P, Row, Button } from './ui';
import { color, space } from '../theme';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { money, monthLabel, dateTime, day, tallyVisible, eventPlace, type NetworkTally } from '../lib/format';
import type { EventRow, Spotlight, Post } from '../lib/types';
import { WEB_URL } from '../lib/config';
import { usePostImpression } from '../lib/impressions';

const price = (i: { pricingMode: string; priceCents: number | null }, l: 'en' | 'es') => i.pricingMode === 'fixed' && i.priceCents != null ? ` · ${money(i.priceCents, l)}` : '';

export function SpotlightCard({ x, full }: { x: Spotlight; full?: boolean }) {
  const { t, locale } = useI18n();
  // Website RR-227: showing the full story counts one visit for the business's Spotlight results (POST /v1/pages/views kind spotlight); its own team is not counted.
  useEffect(() => { if (full) api('/v1/pages/views', { body: { kind: 'spotlight', featureId: x.id } }).catch(() => {}); }, [full, x.id]);
  return (
    <Card dark testID="spotlight-feature">
      {x.coverUrl ? <Image source={{ uri: x.coverUrl }} accessibilityLabel={`${x.business.name}, ${t.spotlightOfMonth}`} style={{ width: '100%', height: 200, borderRadius: 10, marginBottom: space(3) }} resizeMode="cover" /> : null}
      <Eyebrow light>{monthLabel(x.month, locale)} · {x.business.name}</Eyebrow>
      <H2 light>{x.headline}</H2>
      <P light>{full ? x.story : x.story.slice(0, 280) + (x.story.length > 280 ? '…' : '')}</P>
      {full && x.products.length ? <View style={{ marginBottom: space(2) }}><Text style={{ color: color.gold400, fontWeight: '700', marginBottom: 4 }}>{t.featuredProducts}</Text>
        {x.products.map(i => <P light key={i.id} style={{ marginBottom: 2 }}>{i.name}{price(i, locale)}</P>)}</View> : null}
      {full && x.services.length ? <View style={{ marginBottom: space(2) }}><Text style={{ color: color.gold400, fontWeight: '700', marginBottom: 4 }}>{t.featuredServices}</Text>
        {x.services.map(i => <P light key={i.id} style={{ marginBottom: 2 }}>{i.name}{price(i, locale)}</P>)}</View> : null}
      <Button testID="spotlight-meet" title={`${t.meet} ${x.business.name}`} onPress={() => router.push(`/m/${x.business.slug}`)} />
      {full ? <Button kind="dark" testID="spotlight-ask" title={t.askTitle.replace('{name}', x.business.name)} onPress={() => router.push(`/spotlight/ask/${x.id}`)} /> : null}
      {full && x.videoUrl?.startsWith('https://') ? <Button kind="line" title={t.watchInterview} onPress={() => Linking.openURL(x.videoUrl!)} /> : null}
      {!full ? <Pressable testID="spotlight-all" accessibilityRole="link" onPress={() => router.push('/spotlight')}><Text style={{ color: color.gold400, textAlign: 'center', marginTop: space(2), fontWeight: '600' }}>{t.readAllStories} ›</Text></Pressable> : null}
    </Card>
  );
}

export function TallyCard({ n }: { n: NetworkTally | null }) {
  const { t, locale } = useI18n();
  return (
    <Card testID="revenue-tally" style={{ alignItems: 'center' }}>
      <Eyebrow>{t.m2mRevenue}</Eyebrow>
      {tallyVisible(n) ? <>
        <Text testID="revenue-tally-amount" style={{ fontFamily: 'Georgia', fontSize: 38, color: color.emerald950, marginVertical: space(1) }}>{money(n!.amountCents, locale)}</Text>
        <P muted>{n!.reports} {n!.reports === 1 ? t.m2mReport1 : t.m2mReports} · {n!.businesses} {t.m2mBusinesses}</P>
      </> : <P muted>{t.m2mHidden}</P>}
      <P muted style={{ fontSize: 13, textAlign: 'center' }}>{t.m2mExplain}</P>
    </Card>
  );
}

export function EventCard({ e }: { e: EventRow }) {
  const { t, locale } = useI18n();
  return (
    <Card testID="event-card" onPress={() => router.push(`/events/${e.id}`)} label={e.title}>
      {e.status === 'canceled' ? <Text testID="event-canceled" style={{ color: color.danger, fontWeight: '700', fontSize: 13, letterSpacing: 1, marginBottom: 4 }}>{t.canceled.toUpperCase()}</Text> : null}
      <Eyebrow>{dateTime(e.startsAt, locale, e.timeZone)}</Eyebrow>
      <Text style={{ fontSize: 17, fontWeight: '700', color: color.emerald950, marginBottom: 4 }}>{e.title}</Text>
      <P muted numberOfLines={2} testID="event-row-where">{[eventPlace(e, t.virtual), e.organizerName].filter(Boolean).join(' · ')}</P>
      {e.spotsLeft != null ? <P muted style={{ fontSize: 13 }}>{e.spotsLeft} {t.spotsLeft}</P> : null}
    </Card>
  );
}

export function PostCard({ p, onReact, onSave, onMute, count }: { p: Post; onReact?: () => void; onSave?: () => void; onMute?: (type: 'user' | 'business') => void; count?: boolean }) {
  // Counted as an impression on the feed and the post page (website RR-121).
  const seenRef = usePostImpression(count ? p.id : undefined);
  const { t, locale } = useI18n();
  const { me, business } = useSession();
  const [poll, setPoll] = React.useState(p.poll ?? null);
  const [reposts, setReposts] = React.useState(p.counts.reposts);
  const [reposted, setReposted] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  React.useEffect(() => { setPoll(p.poll ?? null); setReposts(p.counts.reposts); }, [p.id, p.poll, p.counts.reposts]);
  const vote = async (optionId: string) => {
    setErr(null);
    try { await api(`/v1/social/posts/${p.id}/vote`, { body: { optionId } });
      setPoll(x => x ? { myVote: optionId, options: x.options.map(o => o.id === optionId ? { ...o, votes: o.votes + 1 } : o) } : x); }
    catch (e) { setErr(errorText(e, t)); }
  };
  const repost = async () => {
    setErr(null);
    try { await api(`/v1/social/posts/${p.id}/repost`, { body: { businessId: business?.id ?? null } }); if (!reposted) setReposts(n => n + 1); setReposted(true); }
    catch (e) { setErr(errorText(e, t)); }
  };
  const isRepost = p.kind === 'repost' && !!p.repostOf;
  return (
    <View ref={seenRef} collapsable={false}>
    <Card testID="post-card">
      {p.pinned ? <P testID="pinned-label" style={{ fontSize: 13, fontWeight: '700', color: color.gold700 }}>{p.pinned.until ? `${t.pinLabel} ${t.pinUntil} ${day(p.pinned.until, locale)}` : t.pinLabel}</P> : null}
      {p.sponsored ? <Eyebrow>{p.sponsored.label || t.sponsored}</Eyebrow> : null}
      <Pressable onPress={() => router.push(`/social/p/${p.id}`)} accessibilityRole="link">
        <Text style={{ fontWeight: '700', color: color.emerald950, fontSize: 15 }}>{p.author.name}{p.business ? ` · ${p.business.name}` : ''}</Text>
        <Text style={{ color: color.inkSoft, fontSize: 12, marginBottom: space(2) }}>{p.publishedAt ? dateTime(p.publishedAt, locale) : ''} · {p.visibility === 'public' ? t.public : t.membersOnly}</Text>
        {isRepost ? <P muted testID="post-repost-label">{t.repostedPost}</P> : null}
        {p.body ? <P>{p.body}</P> : null}
      </Pressable>
      {isRepost ? <P testID="post-original" accessibilityRole="link" onPress={() => router.push(`/social/p/${p.repostOf}`)}>{t.openOriginal}</P> : null}
      {poll ? <View testID="post-poll" style={{ marginBottom: space(2) }}>
        {poll.options.map(o => <Button key={o.id} small kind={poll.myVote === o.id ? 'dark' : 'line'} testID="poll-option" disabled={!me || !!poll.myVote}
          title={`${o.label} · ${o.votes} ${t.votes}`} onPress={() => vote(o.id)} />)}
      </View> : null}
      {p.question ? <Row style={{ marginBottom: space(2), alignItems: 'center' }}>
        <P testID="question-status" style={{ fontSize: 13, fontWeight: '700', color: p.question.answered ? color.gold700 : color.ink }}>{p.question.answered ? t.qaAnswered : t.qaWaiting}</P>
        <P muted testID="question-answers" style={{ fontSize: 13 }}>{`${p.question.answers} ${p.question.answers === 1 ? t.qaAnswerOne : t.qaAnswerMany}`}</P>
        <Button small kind="line" testID="question-answer" title={t.qaAnswer} onPress={() => router.push(`/social/p/${p.id}`)} />
      </Row> : null}
      {err ? <P style={{ color: color.danger, fontSize: 13 }}>{err}</P> : null}
      <Row>
        {onReact ? <Button small kind={p.myReaction ? 'dark' : 'line'} title={`${p.myReaction ? t.liked : t.like} ${p.counts.reactions || ''}`.trim()} onPress={onReact} /> : null}
        <Button small kind="line" title={`${t.comments} ${p.counts.comments || ''}`.trim()} onPress={() => router.push(`/social/p/${p.id}`)} />
        {me && !isRepost && me.user.id !== p.author.id ? <Button small kind={reposted ? 'dark' : 'line'} testID="post-repost" title={`${reposted ? t.reposted : t.repost} ${reposts || ''}`.trim()} onPress={repost} /> : null}
        {onSave ? <Button small kind={p.saved ? 'dark' : 'line'} title={p.saved ? t.saved : t.savePost} onPress={onSave} /> : null}
        <Button small kind="line" title={t.share} onPress={() => Share.share({ message: `${p.body.slice(0, 140)}\n${WEB_URL}${p.permalink}` })} />
        {me && me.user.id !== p.author.id ? <Button small kind="line" testID="post-report" title={t.report}
          onPress={() => router.push({ pathname: '/report', params: { type: 'post', id: p.id, userId: p.author.id, name: p.author.name } })} /> : null}
      </Row>
      {onMute && me && me.user.id !== p.author.id ? <Row style={{ marginTop: space(2) }}>
        <Button small kind="line" testID="post-mute-author" title={`${t.mute} ${p.author.name}`} onPress={() => onMute('user')} />
        {p.business && !me.businesses.some(b => b.id === p.business!.id) ? <Button small kind="line" testID="post-mute-business" title={`${t.mute} ${p.business.name}`} onPress={() => onMute('business')} /> : null}
      </Row> : null}
      <P testID="post-like-this" accessibilityRole="link" style={{ fontSize: 13, marginTop: space(2) }}
        onPress={() => router.push({ pathname: '/like-this', params: { kind: 'post', id: p.id } })}>{t.likeThis}</P>
    </Card>
    </View>
  );
}

export function CreatePostButton() {
  const { t } = useI18n();
  return (
    <Pressable testID="create-post" accessibilityRole="button" accessibilityLabel={t.createPost} onPress={() => router.push('/compose')}
      style={({ pressed }) => ({ position: 'absolute', right: 20, bottom: 20, backgroundColor: color.gold500, borderRadius: 999, paddingVertical: 14, paddingHorizontal: 20,
        shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 5, opacity: pressed ? 0.85 : 1 })}>
      <Text style={{ color: color.emerald950, fontWeight: '800', fontSize: 15 }}>＋ {t.createPost}</Text>
    </Pressable>
  );
}
