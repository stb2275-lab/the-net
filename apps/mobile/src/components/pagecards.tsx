import React, { useState } from 'react';
import { Image, Linking, Pressable, View } from 'react-native';
import { Card, H2, P, Button, Field, Notice, Row } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { DateTimeField } from './datetimefield';

// Website RR-173 (LP-0024): member page cards, podcast clips (show, episode, length) and event photos (event name and date).
// Links only; the same API as the website (/v1/businesses/:id/page-cards).
type PCard = { id: string; kind: string; title: string; url: string; showName: string | null; lengthSeconds: number | null; eventDate: string | null };
type Cards = { podcasts: PCard[]; eventPhotos: PCard[] };
export const clipLength = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const eventDay = (d: string, locale: string) => new Date(`${d}T17:00:00Z`).toLocaleDateString(locale === 'es' ? 'es-US' : 'en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' });

export function PageCards({ businessId, name }: { businessId: string; name: string }) {
  const { t, locale } = useI18n();
  const { data } = useLoad(() => api<Cards>(`/v1/businesses/${businessId}/page-cards`, { auth: false }).catch(() => null), [businessId], `page-cards-${businessId}`);
  if (!data || (!data.podcasts.length && !data.eventPhotos.length)) return null;
  return <>
    {data.podcasts.length ? <Card testID="podcast-cards">
      <H2>{t.pgcPodcasts}</H2>
      <P muted style={{ fontSize: 13 }}>{t.pgcPodcastsNote.replace('{name}', name)}</P>
      {data.podcasts.map(c => <View key={c.id} testID="podcast-card" style={{ marginBottom: 8 }}>
        <P style={{ fontWeight: '700' }}>{c.title}</P>
        <P muted style={{ fontSize: 13 }}>{`${c.showName ?? ''} · ${clipLength(c.lengthSeconds ?? 0)}`}</P>
        <Button small kind="line" title={t.pgcListen} onPress={() => Linking.openURL(c.url)} testID="podcast-listen" />
      </View>)}
    </Card> : null}
    {data.eventPhotos.length ? <Card testID="event-photo-cards">
      <H2>{t.pgcPhotos}</H2>
      {data.eventPhotos.map(c => <Pressable key={c.id} accessibilityRole="link" accessibilityLabel={c.title} onPress={() => Linking.openURL(c.url)} testID="event-photo-card" style={{ marginBottom: 10 }}>
        <Image source={{ uri: c.url }} accessibilityIgnoresInvertColors style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 8 }} resizeMode="cover" />
        <P style={{ fontWeight: '700', marginTop: 4 }}>{c.title}</P>
        <P muted style={{ fontSize: 13 }}>{eventDay(c.eventDate!, locale)}</P>
      </Pressable>)}
    </Card> : null}
  </>;
}

export function PageCardsForm({ businessId }: { businessId: string }) {
  const { t, locale } = useI18n();
  const { data, reload } = useLoad(() => api<Cards>(`/v1/businesses/${businessId}/page-cards`), [businessId], `page-cards-own-${businessId}`);
  const [pod, setPod] = useState({ title: '', showName: '', url: '', minutes: '', seconds: '0' });
  const [ph, setPh] = useState({ title: '', url: '', eventDate: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const path = `/v1/businesses/${businessId}/page-cards`;
  const run = async (k: string, f: () => Promise<unknown>, ok?: string) => {
    setBusy(k); setMsg(null);
    try { await f(); if (ok) setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const cards = data ? [...data.podcasts, ...data.eventPhotos] : [];
  return <Card testID="page-cards-form">
    <H2>{t.pgcFormTitle}</H2>
    <P muted style={{ fontSize: 13 }}>{t.pgcFormNote}</P>
    {msg ? <Notice tone={msg.tone} testID="page-cards-msg">{msg.text}</Notice> : null}
    {cards.length ? cards.map(c => <View key={c.id} testID="page-card-row" style={{ marginBottom: 6 }}>
      <P>{`${c.title} · ${c.kind === 'podcast' ? `${c.showName}, ${clipLength(c.lengthSeconds ?? 0)}` : eventDay(c.eventDate!, locale)}`}</P>
      <Button small kind="line" title={t.pgcRemove} busy={busy === c.id} onPress={() => run(c.id, () => api(`${path}/${c.id}`, { method: 'DELETE' }))} testID="page-card-remove" />
    </View>) : <P muted testID="page-cards-none">{t.pgcNone}</P>}
    <H2>{t.pgcAddPodcast}</H2>
    <Field label={t.pgcEpisode} value={pod.title} onChangeText={v => setPod({ ...pod, title: v })} maxLength={160} testID="pgc-pod-title" />
    <Field label={t.pgcShow} value={pod.showName} onChangeText={v => setPod({ ...pod, showName: v })} maxLength={120} testID="pgc-pod-show" />
    <Field label={t.pgcClipUrl} value={pod.url} onChangeText={v => setPod({ ...pod, url: v })} autoCapitalize="none" keyboardType="url" maxLength={500} testID="pgc-pod-url" />
    <Row>
      <View style={{ flex: 1 }}><Field label={t.pgcMinutes} value={pod.minutes} onChangeText={v => setPod({ ...pod, minutes: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={3} testID="pgc-pod-min" /></View>
      <View style={{ flex: 1 }}><Field label={t.pgcSeconds} value={pod.seconds} onChangeText={v => setPod({ ...pod, seconds: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={2} testID="pgc-pod-sec" /></View>
    </Row>
    <Button kind="line" title={t.pgcAddPodcastBtn} busy={busy === 'pod'} disabled={!pod.title.trim() || !pod.showName.trim() || !pod.url.trim() || !pod.minutes}
      onPress={() => run('pod', async () => { await api(path, { body: { kind: 'podcast', title: pod.title.trim(), showName: pod.showName.trim(), url: pod.url.trim(), minutes: Number(pod.minutes), seconds: Number(pod.seconds || 0) } }); setPod({ title: '', showName: '', url: '', minutes: '', seconds: '0' }); }, t.pgcAdded)} testID="pgc-pod-add" />
    <H2>{t.pgcAddPhotos}</H2>
    <Field label={t.pgcEventName} value={ph.title} onChangeText={v => setPh({ ...ph, title: v })} maxLength={160} testID="pgc-ph-title" />
    <Field label={t.pgcPhotoUrl} value={ph.url} onChangeText={v => setPh({ ...ph, url: v })} autoCapitalize="none" keyboardType="url" maxLength={500} testID="pgc-ph-url" />
    <DateTimeField mode="date" label={t.pgcEventDate} value={ph.eventDate} onChange={v => setPh({ ...ph, eventDate: v })} testID="pgc-ph-date" />
    <Button kind="line" title={t.pgcAddPhotosBtn} busy={busy === 'ph'} disabled={!ph.title.trim() || !ph.url.trim() || !ph.eventDate}
      onPress={() => run('ph', async () => { await api(path, { body: { kind: 'event_photos', title: ph.title.trim(), url: ph.url.trim(), eventDate: ph.eventDate } }); setPh({ title: '', url: '', eventDate: '' }); }, t.pgcAdded)} testID="pgc-ph-add" />
  </Card>;
}
