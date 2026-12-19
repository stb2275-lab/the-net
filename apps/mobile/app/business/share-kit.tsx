import React, { useState } from 'react';
import { Linking, Share, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { useSession } from '../../src/lib/session';
import { tagList, withTags } from '../../src/lib/handles';
import { withMember } from '../../src/components/membergate';

// Share Kit, the same as the website's /portal/share (/v1/share-kit): approved material about member businesses, ready to share on the member's
// own accounts. Three separate counts: kit buttons used (intent only), posts the member records with the public link, and clicks on the
// business's tracked link. THE NET never posts for the member and never asks for social passwords.
type Item = { id: string; kind: string; title: string; assetUrl: string; caption: string | null; business: { id: string; name: string; slug: string; socialHandles?: Record<string, string | null> | null };
  own: boolean; trackedLink: string | null; counts: { intents: number; confirmedPosts: number; trackedClicks: number } };
const PLATFORMS: [string, string][] = [['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['email', 'Email'], ['other', '']];
const CHANNELS: [string, string, (u: string, c: string, subject: string) => string][] = [
  ['linkedin', 'LinkedIn', u => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(u)}`],
  ['facebook', 'Facebook', u => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}`],
  ['x', 'X', (u, c) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(c)}&url=${encodeURIComponent(u)}`],
  ['email', 'Email', (u, c, s) => `mailto:?subject=${encodeURIComponent(s)}&body=${encodeURIComponent(`${c}\n\n${u}`)}`],
];
type Msg = { tone: 'ok' | 'error'; text: string } | null;

function ItemCard({ i, biz, reload }: { i: Item; biz: string; reload: () => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [link, setLink] = useState(i.trackedLink);
  const [note, setNote] = useState<Msg>(null); const [busy, setBusy] = useState(false);
  const [channels, setChannels] = useState(false);
  const [post, setPost] = useState(false); const [platform, setPlatform] = useState(''); const [url, setUrl] = useState('');
  const [withdraw, setWithdraw] = useState(false); const [reason, setReason] = useState('');
  // Items about another business carry its tag line after a blank line, the same as the website (RR-163).
  const tags = i.own ? [] : tagList(i.business.socialHandles);
  const caption = i.own ? (i.caption ?? i.title) : withTags(i.caption ?? i.title, i.business.socialHandles);
  const intent = (action: string, channel?: string) => api(`/v1/share-kit/items/${i.id}/intent`, { body: { businessId: biz, action, ...(channel ? { channel } : {}) } }).catch(() => undefined);
  // The tracked link is made once, the first time it is copied or shared, and reused after that.
  const ensure = async () => {
    if (link) return link;
    try { const r = await api<{ trackedLink: string }>(`/v1/share-kit/items/${i.id}/link`, { body: { businessId: biz } }); setLink(r.trackedLink); return r.trackedLink; }
    catch (e) { setNote({ tone: 'error', text: errorText(e, t) }); return null; }
  };
  const copy = async (text: string, action: string, done: string) => {
    try { await Clipboard.setStringAsync(text); setNote({ tone: 'ok', text: done }); } catch { setNote({ tone: 'error', text: t.skCopyBlocked }); }
    await intent(action);
  };
  const act = async (fn: () => Promise<unknown>) => {
    setNote(null); setBusy(true);
    try { await fn(); setNote({ tone: 'ok', text: t.gvDone }); reload(); } catch (e) { setNote({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const okUrl = /^https:\/\/\S+$/.test(url.trim());
  const pl = (k: string) => PLATFORMS.find(p => p[0] === k)?.[1] || t.platformOther;
  return (
    <Card testID="sk-item">
      <H2>{i.title}</H2>
      <P muted style={{ fontSize: 13 }}>{`${i.own ? t.skAboutYours : `${t.skAbout} ${i.business.name}`} · ${tx[`lbKind_${i.kind}`] ?? i.kind}`}</P>
      {i.caption ? <P>{i.caption}</P> : null}
      {tags.length ? <P style={{ fontSize: 13 }} testID="sk-tag-handles">{`${t.socTag} ${i.business.name}: ${tags.map(x => `${x.label} ${x.tag}`).join(' · ')}. ${t.socTagNote}`}</P> : null}
      <P style={{ fontSize: 13 }} testID="sk-link">{`${t.skYourLink}: ${link ?? t.skLinkLater}`}</P>
      <Row style={{ marginTop: 6 }}>
        <Button small title={t.skCopyCaption} onPress={async () => { const l = await ensure(); await copy(`${caption}${l ? ' ' + l : ''}`.trim(), 'copy_caption', t.skCaptionCopied); }} testID="sk-copy-caption" />
        <Button small kind="line" title={t.skCopyLink} onPress={async () => { const l = await ensure(); if (l) await copy(l, 'copy_link', t.skLinkCopied); }} testID="sk-copy-link" />
        {/^https:\/\//.test(i.assetUrl) ? <Button small kind="line" title={t.skDownload} onPress={() => { void intent('download'); Linking.openURL(i.assetUrl); }} testID="sk-download" /> : null}
        <Button small kind="dark" title={t.share} onPress={async () => {
          const l = await ensure(); if (!l) return;
          try {
            const r = await Share.share({ title: i.title, message: `${caption} ${l}`, url: l });
            if (r.action === Share.sharedAction) { await intent('native_share'); setNote({ tone: 'ok', text: t.skShared }); return; }
          } catch { /* not available here: show the channels */ }
          setChannels(true);
        }} testID="sk-share" />
      </Row>
      {channels && link ? <Row style={{ marginTop: 6 }}>{CHANNELS.map(([k, label, mk]) => <Chip key={k} label={label} onPress={() => { void intent('channel', k); Linking.openURL(mk(link, caption, t.skEmailSubject)); }} testID={`sk-ch-${k}`} />)}</Row> : null}
      {note ? <Notice tone={note.tone} testID="sk-msg">{note.text}</Notice> : null}
      <P style={{ fontSize: 13 }} testID="sk-counts">{`${i.counts.intents} ${t.skUses} · ${i.counts.confirmedPosts} ${t.skPosts} · ${i.counts.trackedClicks} ${t.skClicks} ${i.own ? t.skAllMembers : t.skYourBusiness}`}</P>
      {!i.own ? <View style={{ marginTop: 6 }}>
        <Button small kind="line" title={t.skPosted} onPress={() => setPost(!post)} testID="sk-posted" />
        {post ? <View style={{ marginTop: 6 }}>
          <P style={{ fontSize: 13, marginBottom: 4 }}>{t.skWhere}</P>
          <Row style={{ marginBottom: 8 }}>{PLATFORMS.map(([k]) => <Chip key={k} label={pl(k)} active={platform === k} onPress={() => setPlatform(k)} testID={`sk-pl-${k}`} />)}</Row>
          <Field label={t.skPostLink} value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" maxLength={500} testID="sk-post-url" />
          <Button small busy={busy} disabled={!platform || !okUrl} title={t.skRecord} onPress={() => act(async () => {
            await api('/v1/spotlight/shares', { body: { businessId: biz, featuredBusinessId: i.business.id, itemId: i.id, platform, url: url.trim() } });
            setPost(false); setUrl(''); setPlatform('');
          })} testID="sk-record" />
        </View> : null}
      </View> : <View style={{ marginTop: 6 }}>
        <Button small kind="line" title={t.skWithdrawOpen} onPress={() => setWithdraw(!withdraw)} testID="sk-withdraw-open" />
        {withdraw ? <View style={{ marginTop: 6 }}>
          <P style={{ fontSize: 13 }}>{t.skWithdrawNote}</P>
          <Field label={t.skReason} value={reason} onChangeText={setReason} maxLength={500} testID="sk-reason" />
          <Button small kind="danger" busy={busy} title={t.skWithdraw} onPress={() => act(() => api(`/v1/share-kit/items/${i.id}/withdraw`, { body: reason.trim() ? { reason: reason.trim() } : {} }))} testID="sk-withdraw" />
        </View> : null}
      </View>}
    </Card>
  );
}

function ShareKit() {
  const { t } = useI18n();
  const { business } = useSession();
  const biz = business?.id;
  const { data, error, loading, reload } = useLoad(() => biz ? api<{ items: Item[] }>(`/v1/share-kit/items?businessId=${biz}`).then(r => r.items) : Promise.resolve(null), [biz], 'sk-' + (biz ?? ''));
  if (!biz) return <Screen testID="share-kit" edges={['bottom']}><Notice>{t.skNoBiz}</Notice></Screen>;
  return (
    <Screen testID="share-kit" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted>{t.skIntro}</P>
      <P style={{ fontSize: 13 }} testID="share-scoreboard-link">{`${t.skScoreLine} `}<P accessibilityRole="link" style={{ fontSize: 13, textDecorationLine: 'underline' }} onPress={() => router.push('/scoreboard')}>{t.skScoreLink}</P>.</P>
      {(loading || error) && !data ? <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />
        : data?.length ? data.map(i => <ItemCard key={i.id} i={i} biz={biz} reload={reload} />)
        : <P muted testID="sk-none">{t.skNone}</P>}
    </Screen>
  );
}

export default withMember(ShareKit, false);
