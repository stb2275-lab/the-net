import React, { useState } from 'react';
import { Image, Linking } from 'react-native';
import { router } from 'expo-router';
import { Card, H2, P, Button, Field, Chip, Row, Notice, Eyebrow } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { errorText } from '../lib/errors';

type Asset = { id: string; kind: string; caption: string; name: string | null; state: string; confirmed: boolean; eligible: boolean; reason: string | null };
type Recap = { canManage: boolean; canModerate: boolean; discussionPostId: string | null; visibility: string; assets: Asset[]; hasMore: boolean };
type Option = { id: string; kind: string; name: string | null };
type MediaFile = { url?: string; thumbnailUrl?: string | null; altText?: string | null; kind: string };

/** An event shows its recap once it has ended, the same rule as the website's event pages. */
export const recapOpen = (e: { endsAt: string; status: string }) => Date.parse(e.endsAt) <= Date.now() && ['published', 'completed'].includes(e.status);

function Media({ a }: { a: Asset }) {
  const { t } = useI18n();
  const m = useLoad(() => api<MediaFile>(`/v1/media/${a.id}`), [a.id], `media-${a.id}`);
  if (m.loading && !m.data) return null;
  if (!m.data?.url) return <P muted style={{ fontSize: 13 }} testID="recap-missing">{t.rcMissing}</P>;
  if (m.data.kind === 'video' || a.kind !== 'photo') return <Button small kind="line" title={t.rcPlay} onPress={() => Linking.openURL(m.data!.url!)} testID="recap-play" />;
  return <Image source={{ uri: m.data.url }} accessibilityLabel={m.data.altText || a.caption || t.rcPhotoAlt} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 8, marginBottom: 6 }} resizeMode="cover" testID="recap-photo" />;
}

// Website RR-210 (V30 0058): photos and videos from the host business media library shown after an event ends. On-site files only,
// no outside video links (Steven, 19 December 2026 02:40 UTC). The host adds files and withdraws them; THE NET staff removal stays on the website office.
export function EventRecapPanel({ eventId, editor = false }: { eventId: string; editor?: boolean }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me } = useSession();
  const base = `/v1/events/${eventId}`;
  const { data, reload } = useLoad(() => api<Recap>(`${base}/recap`).catch(() => null), [eventId, me?.user.id], `recap-${eventId}-${me?.user.id ?? 'v'}`);
  const edit = editor && !!data?.canManage;
  const opts = useLoad(() => edit ? api<{ assets: Option[]; hasMore: boolean }>(`${base}/recap/options`) : Promise.resolve(null), [eventId, edit], `recap-opts-${eventId}`);
  const [kind, setKind] = useState<'photo' | 'video'>('photo');
  const [pick, setPick] = useState<string | null>(null); const [caption, setCaption] = useState(''); const [rights, setRights] = useState(false);
  const [withdrawFor, setWithdrawFor] = useState<string | null>(null); const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (!data) return null;
  const good = (x: Asset) => x.state === 'visible' && x.confirmed && x.eligible;
  const shown = data.assets.filter(x => editor || good(x));
  if (!editor && !shown.length) return null;
  const add = async () => {
    setMsg(null);
    try {
      await api(`${base}/media`, { body: { assetId: pick, kind, caption: caption.trim(), rightsConfirmed: true } });
      setMsg({ tone: 'ok', text: t.rcAdded }); setPick(null); setCaption(''); setRights(false); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const withdraw = (x: Asset) => async () => {
    setMsg(null);
    try {
      await api(`${base}/recap/asset/${x.id}/remove`, { body: { reason: reason.trim() } });
      setMsg({ tone: 'ok', text: t.rcWithdrawn }); setWithdrawFor(null); setReason(''); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const files = (opts.data?.assets ?? []).filter(o => o.kind === (kind === 'photo' ? 'image' : 'video'));
  return (
    <Card testID="event-recap">
      <H2>{t.rcTitle}</H2>
      {msg ? <Notice tone={msg.tone} testID="recap-msg">{msg.text}</Notice> : null}
      {data.discussionPostId ? <Button small kind="line" title={t.rcDiscussion} onPress={() => router.push(`/social/p/${data.discussionPostId}`)} testID="recap-discussion" /> : null}
      {!shown.length ? <P muted testID="recap-empty">{t.rcEmpty}</P> : null}
      {shown.map(x => <Card key={x.id} testID="recap-item">
        {good(x) ? <Media a={x} /> : <Eyebrow>{tx[`rcSt_${x.state}`] ?? x.state}</Eyebrow>}
        <P testID="recap-caption">{x.caption || (editor ? x.name : '') || (x.kind === 'photo' ? t.rcPhoto : t.rcVideo)}</P>
        {editor && x.reason ? <P muted style={{ fontSize: 13 }} testID="recap-reason">{`${t.rcReason}: ${x.reason}`}</P> : null}
        {edit && x.state === 'visible' ? (withdrawFor === x.id ? <>
          <Field label={t.rcReason} value={reason} onChangeText={setReason} maxLength={500} testID="recap-withdraw-reason" />
          <Button small kind="line" title={t.rcWithdraw} disabled={reason.trim().length < 3} onPress={withdraw(x)} testID="recap-withdraw-send" />
        </> : <Button small kind="line" title={t.rcWithdraw} onPress={() => { setWithdrawFor(x.id); setReason(''); }} testID="recap-withdraw" />) : null}
      </Card>)}
      {edit ? <Card testID="recap-add">
        <P style={{ fontWeight: '700' }}>{t.rcAddHead}</P>
        <P muted style={{ fontSize: 13 }} testID="recap-add-line">{t.rcAddLine.replace('{a}', data.visibility === 'public' ? t.rcPublic : t.rcMembers)}</P>
        {opts.data && !opts.data.assets.length ? <P style={{ fontSize: 13 }} testID="recap-no-files">{t.rcNoFiles}</P> : opts.data ? <>
          <Row>{(['photo', 'video'] as const).map(k => <Chip key={k} label={k === 'photo' ? t.rcPhoto : t.rcVideo} active={kind === k} onPress={() => { setKind(k); setPick(null); }} testID={`recap-kind-${k}`} />)}</Row>
          {files.length ? <Row style={{ marginTop: 6 }}>{files.map(o => <Chip key={o.id} label={o.name || t.rcUntitled} active={pick === o.id} onPress={() => setPick(o.id)} testID="recap-file" />)}</Row>
            : <P muted style={{ fontSize: 13 }}>{t.rcNoFiles}</P>}
          <Field label={t.rcCaption} value={caption} onChangeText={setCaption} maxLength={500} testID="recap-caption-field" />
          <P accessibilityRole="checkbox" accessibilityState={{ checked: rights }} aria-checked={rights} onPress={() => setRights(!rights)} testID="recap-rights">{`${rights ? '☑' : '☐'} ${t.rcRights}`}</P>
          <Button small title={kind === 'photo' ? t.rcAddPhoto : t.rcAddVideo} disabled={!pick || !rights} onPress={add} testID="recap-add-go" />
        </> : null}
      </Card> : null}
    </Card>
  );
}
