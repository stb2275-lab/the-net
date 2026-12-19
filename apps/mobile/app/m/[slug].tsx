import React, { useEffect, useState } from 'react';
import { Linking, Share, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { WEB_URL } from '../../src/lib/config';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Eyebrow, Card, Button, LoadState, Notice, Chip, Row } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { tagList, handleUrl } from '../../src/lib/handles';
import { errorText } from '../../src/lib/errors';
import type { Business } from '../../src/lib/types';
import { ListingCard, type PublicListing } from '../../src/components/listings';
import { SaveButton } from '../../src/components/save';
import { AskBusiness } from '../../src/components/askbusiness';
import { StoryPage, type PagePayload } from '../../src/components/storypage';
import { PageCards } from '../../src/components/pagecards';
import { credKindLabel } from '../../src/components/govmore';

// Website RR-211: credentials THE NET checked, shown only while the check is current and only when the business chose to show them.
type VCred = { id: string; kind: string; issuer: string; jurisdiction: string | null; scope: string | null; validUntil: string };

const hostOf = (u: string) => u.replace(/^https?:\/\//i, '').split(/[/?#:]/)[0]!.replace(/^www\./i, '').toLowerCase();

type Ind = { id: number; nameEn: string; nameEs: string };
type Contact = { personName?: string | null; personTitle?: string | null; phone?: string | null; email?: string | null; address?: string | null; hours?: string | null };

export default function MemberScreen() {
  const { slug, src, preview, lang } = useLocalSearchParams<{ slug: string; src?: string; preview?: string; lang?: string }>();
  const { t, locale } = useI18n();
  const { me } = useSession();
  const [err, setErr] = useState<string | null>(null);
  const { data, error, loading, offline, reload } = useLoad(() => api<{ business: Business; industries: Ind[]; verifiedCredentials?: VCred[]; testimonials?: PagePayload['testimonials'] }>(`/v1/businesses/by-slug/${encodeURIComponent(slug)}`), [slug], 'member-' + slug);
  const b = data?.business;
  // Website RR-181: items from fellow members this business features, and its contact details and hours by its card's who-sees settings.
  const featured = useLoad(() => b ? api<{ listings: PublicListing[] }>(`/v1/listings/featured-on/${b.id}`).then(r => r.listings).catch(() => [] as PublicListing[]) : Promise.resolve([] as PublicListing[]), [b?.id, me?.user.id]);
  const contact = useLoad(() => b ? api<{ contact: Contact | null }>(`/v1/cards/page/${b.id}`).then(r => r.contact).catch(() => null) : Promise.resolve(null), [b?.id, me?.user.id]);
  const [askOpen, setAskOpen] = useState(false);
  const listings = useLoad(() => b ? api<{ listings: PublicListing[] }>(`/v1/listings?businessId=${b.id}&limit=30`).then(r => r.listings) : Promise.resolve([] as PublicListing[]), [b?.id, me?.user.id]);
  // Follow a member business (website RR-58: GET /v1/social/following reads the state and the follower count; POST /v1/social/follow changes it).
  const fol = useLoad(() => b ? api<{ following: boolean; followers: number }>(`/v1/social/following?targetType=business&targetId=${b.id}`) : Promise.resolve(null), [b?.id, me?.user.id]);
  const own = !!me?.businesses.some(x => x.id === b?.id);
  // Website RR-161 (LP-0028): people of other member businesses who posted about this one, first name and business, newest first.
  const fby = useLoad(() => b ? api<{ total: number; people: { firstName: string; business: { name: string; slug: string } }[] }>(`/v1/businesses/${b.id}/featured-by`, { auth: false }).catch(() => null) : Promise.resolve(null), [b?.id]);
  // The story page (sections, portfolio, testimonials, booking), as on the website's /m page. With ?preview=1 the business team sees its own page
  // as it will look, published or not, drafts included, in English or Spanish (?lang=es), from GET /v1/pages/:id/preview (website RR-158).
  const pv = preview === '1' ? me?.businesses.find(x => x.slug === slug) ?? null : null;
  const pageLocale = pv ? (lang === 'es' ? 'es' : 'en') : locale;
  const story = useLoad(() => (pv ? api<PagePayload>(`/v1/pages/${pv.id}/preview?locale=${pageLocale}`)
    : api<PagePayload>(`/v1/pages/by-slug/${encodeURIComponent(slug)}?locale=${pageLocale}`, { auth: false })).catch(() => null), [slug, pv?.id, pageLocale]);
  // One view of this member page for its business (website RR-89, POST /v1/pages/views), sent once the page has loaded; the business's own people are not counted.
  const viewed = b && !pv && (!me || !own) ? b.slug : null;
  useEffect(() => { if (viewed) api('/v1/pages/views', { body: { kind: 'profile', slug: viewed } }).catch(() => {}); }, [viewed]);
  const toggleFollow = async () => {
    setErr(null);
    try { await api('/v1/social/follow', { body: { targetType: 'business', targetId: b!.id, follow: !fol.data?.following } }); fol.reload(); } catch (e) { setErr(errorText(e, t)); }
  };
  const [shareNote, setShareNote] = useState('');
  const shareBiz = async (x: Business) => {
    const link = `${WEB_URL}/m/${x.slug}`;
    try {
      const r = await Share.share({ title: x.name, message: `${x.name} on THE NET ${link}`, url: link });
      if (r.action === Share.sharedAction || r.action === Share.dismissedAction) { setShareNote(''); return; }
    } catch { /* no share sheet here: copy the link */ }
    try { await Clipboard.setStringAsync(link); setShareNote(t.mpgShareCopied); }
    catch { setShareNote(`${t.mpgShareBlocked} ${link}`); }
  };
  const message = async () => {
    setErr(null);
    try {
      const c = await api<{ id: string }>('/v1/network/message-business', { body: { businessId: b!.id } });
      router.push({ pathname: '/conversation/[id]', params: { id: c.id, title: b!.name } });
    } catch (e) { setErr(errorText(e, t)); }
  };
  return (
    <Screen testID="member" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: b?.name ?? '' }} />
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {b ? <>
        {pv ? <Notice tone="info" testID="page-preview-banner">{story.data?.page?.status === 'published' ? t.pgPreviewLive : t.pgPreviewDraft}</Notice> : null}
        {b.verified ? <Eyebrow>{t.verified}</Eyebrow> : null}
        {(b as Business & { incubatorGraduate?: boolean }).incubatorGraduate ? <Chip label={t.inGraduate} active onPress={() => router.push('/incubator')} testID="incubator-graduate" /> : null}
        <H1>{b.name}</H1>
        <P muted>{[b.city, b.region].filter(Boolean).join(', ')}{data!.industries.length ? ' · ' + data!.industries.map(i => locale === 'es' ? i.nameEs : i.nameEn).join(', ') : ''}</P>
        {fol.data ? <P muted testID="member-followers" style={{ fontSize: 13 }}>{`${fol.data.followers} ${fol.data.followers === 1 ? t.followerOne : t.followersCount}`}</P> : null}
        {me && !own ? <SaveButton kind="business" refId={b.id} testID="member-save" onError={setErr} /> : null}
        {me && !own && fol.data ? <Button small kind={fol.data.following ? 'line' : 'gold'} title={fol.data.following ? t.followingBtn : t.follow} onPress={toggleFollow} testID="member-follow" /> : null}
        {b.summary ? <P>{b.summary}</P> : null}
        {b.services ? <Card><Eyebrow>{t.services}</Eyebrow><P>{b.services}</P></Card> : null}
        {b.offersToMembers ? <Card><Eyebrow>{t.offersToMembers}</Eyebrow><P>{b.offersToMembers}</P></Card> : null}
        {b.seeksFromMembers ? <Card><Eyebrow>{t.seeksFromMembers}</Eyebrow><P>{b.seeksFromMembers}</P></Card> : null}
        {b.serviceArea ? <P muted>{t.serviceArea}: {b.serviceArea}</P> : null}
        {b.socialLinks?.length ? <P style={{ fontSize: 14 }} testID="social-links">{b.socialLinks.map((u, i) => <React.Fragment key={u}>{i ? ', ' : ''}<P accessibilityRole="link" testID="social-link" style={{ fontSize: 14, textDecorationLine: 'underline' }} onPress={() => Linking.openURL(u)}>{hostOf(u)}</P></React.Fragment>)}</P> : null}
        {tagList(b.socialHandles).length ? <P style={{ fontSize: 14 }} testID="social-handles">{`${t.socTagUs}: `}{tagList(b.socialHandles).map((x, n) => <React.Fragment key={x.platform}>{n ? ' · ' : ''}<P accessibilityRole="link" testID={`social-handle-${x.platform}`} style={{ fontSize: 14, textDecorationLine: 'underline' }} onPress={() => Linking.openURL(handleUrl(x.platform, x.handle))}>{`${x.label} ${x.tag}`}</P></React.Fragment>)}</P> : null}
        {/* Website RR-181: visitors stay on THE NET. The request goes through the question form on this page. */}
        {own ? null : askOpen ? <AskBusiness name={b.name} slug={b.slug} qr={src === 'qr'} /> : <Button kind="gold" title={t.mpRequestBooking} onPress={() => setAskOpen(true)} testID="request-booking" />}
        {contact.data && Object.values(contact.data).some(Boolean) ? <Card testID="page-contact">
          {contact.data.personName ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcContact}: `}</Text>{`${contact.data.personName}${contact.data.personTitle ? `, ${contact.data.personTitle}` : ''}`}</P> : null}
          {contact.data.phone ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcPhone}: `}</Text><Text accessibilityRole="link" testID="page-phone" style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(`tel:${contact.data!.phone!.replace(/[^0-9+]/g, '')}`)}>{contact.data.phone}</Text></P> : null}
          {contact.data.email ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcEmail}: `}</Text><Text accessibilityRole="link" testID="page-email" style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL(`mailto:${contact.data!.email}`)}>{contact.data.email}</Text></P> : null}
          {contact.data.address ? <P><Text style={{ fontWeight: '700' }}>{`${t.pcAddress}: `}</Text>{contact.data.address}</P> : null}
          {contact.data.hours ? <P testID="page-hours"><Text style={{ fontWeight: '700' }}>{`${t.pcHours}: `}</Text>{contact.data.hours}</P> : null}
        </Card> : null}
        {data?.verifiedCredentials?.length ? <Card testID="verified-credentials">
          <H2>{t.vcChecked}</H2>
          <P muted style={{ fontSize: 13 }}>{t.vcCheckedLine}</P>
          {data.verifiedCredentials.map(c => <P key={c.id} testID="verified-credential" style={{ fontSize: 14, marginTop: 6 }}><Text style={{ fontWeight: '700' }}>{credKindLabel(t, c.kind)}</Text>{`\n${c.issuer}${c.jurisdiction ? `, ${c.jurisdiction}` : ''}${c.scope ? `. ${c.scope}` : ''}. ${t.vcCheckedThrough.replace('{d}', c.validUntil)}`}</P>)}
        </Card> : null}
        {/* Website RR-213 (click test P2-W01): approved testimonials show even before the business publishes its showcase page. */}
        {story.data ? <StoryPage p={story.data.testimonials?.length || !data?.testimonials?.length ? story.data : { ...story.data, testimonials: data.testimonials }} />
          : data?.testimonials?.length ? <StoryPage p={{ page: null, sections: [], projects: [], testimonials: data.testimonials }} /> : null}
        <PageCards businessId={b.id} name={b.name} />
        {fby.data && fby.data.total > 0 ? <Card testID="featured-by">
          <H2>{t.fbyTitle}</H2>
          <P muted style={{ fontSize: 13 }}>{t.fbyNote.replace('{name}', b.name)}</P>
          <Row>
            {fby.data.people.map((x, i) => <Chip key={i} label={`${x.firstName} · ${x.business.name}`} onPress={() => router.push(`/m/${x.business.slug}`)} testID="featured-by-pill" />)}
            {fby.data.total > fby.data.people.length ? <P muted testID="featured-by-more">{t.fbyMore.replace('{n}', String(fby.data.total - fby.data.people.length))}</P> : null}
          </Row>
        </Card> : null}
        {listings.data?.length ? <View testID="storefront"><H2>{t.productsTitle}</H2>{listings.data.map(l => <ListingCard key={l.id} l={l} own={own} />)}
          <P muted style={{ fontSize: 13 }} testID="storefront-note">{t.sfOwnNote.replace(/\{name\}/g, b.name)}</P></View> : null}
        {featured.data?.length ? <View testID="featured-members"><H2>{t.sfFeatured}</H2>{featured.data.map(l => <ListingCard key={l.id} l={l} by own={!!me?.businesses.some(x => x.id === l.businessId)} />)}</View> : null}
        {err ? <Notice tone="error">{err}</Notice> : null}
        {own || askOpen ? null : <AskBusiness name={b.name} slug={b.slug} qr={src === 'qr'} />}
        {me ? <Button kind="dark" title={t.messageMember} onPress={message} testID="member-message" /> : null}
        {me && !own && me.businesses.length ? <Button kind="line" title={t.nwRequestMeeting} testID="member-request-o2o" onPress={() => router.push({ pathname: '/business/network', params: { tab: 'meetings', to: b.id, toName: b.name } })} /> : null}
        {/* Website RR-123 (S25-0100, 0101, 0211): connect, refer and share. A signed-out visitor signs in first. */}
        {!own && (!me || me.businesses.length) ? <Button kind="gold" title={t.mpgConnect} testID="member-ask-intro" onPress={() => me ? router.push({ pathname: '/business/introductions', params: { to: b.id, toName: b.name } }) : router.push('/sign-in')} /> : null}
        {!own && (!me || me.businesses.length) ? <Button kind="line" title={t.mpgRefer} testID="member-refer" onPress={() => me ? router.push({ pathname: '/business/referrals', params: { to: b.id, toName: b.name } }) : router.push('/sign-in')} /> : null}
        <Button kind="line" title={t.mpgShare} testID="member-share" onPress={() => shareBiz(b)} />
        {shareNote ? <P muted style={{ fontSize: 13 }} testID="member-share-note" accessibilityRole="alert">{shareNote}</P> : null}
        <Button kind="line" title={t.likeThis} testID="member-like-this" onPress={() => router.push({ pathname: '/like-this', params: { kind: 'business', id: b.id } })} />
        {me ? <Button kind="line" small title={t.report} testID="member-report" onPress={() => router.push({ pathname: '/report', params: { type: 'business', id: b.id, name: b.name } })} /> : null}
      </> : null}
    </Screen>
  );
}
