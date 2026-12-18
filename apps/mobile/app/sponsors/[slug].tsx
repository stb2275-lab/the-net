import React, { useEffect } from 'react';
import { Linking } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Eyebrow, Card, Button, LoadState } from '../../src/components/ui';
import { ListingCard, type PublicListing } from '../../src/components/listings';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { dateTime, day } from '../../src/lib/format';
import { AskBusiness } from '../../src/components/askbusiness';

type Profile = {
  sponsor: { name: string; slug: string; tier: string };
  business: { id: string; name: string; summary: string | null; services: string | null; website: string | null; city: string | null; region: string | null; verified: boolean };
  story: string | null; buttons: { bookingUrl: string | null }; memberPage: string | null;
  listings: PublicListing[]; offers: { id: string; title: string; details: string | null; terms: string | null; endsOn: string | null }[] | null; offerCount: number;
  events: { id: string; title: string; startsAt: string; timeZone: string; venueName: string | null }[];
  contact: { personName?: string | null; personTitle?: string | null; phone?: string | null; email?: string | null } | null;
};

// A current sponsor's profile, the same record as the website's /sponsors/[slug] (website RR-59, GET /v1/spotlight/sponsors/profile/:slug).
// Visitors and other members ask the sponsor a question there (website RR-91); a sponsored placement link carries ?ad=<placement>.
export default function SponsorScreen() {
  const { slug, ad } = useLocalSearchParams<{ slug: string; ad?: string }>();
  const adId = ad && /^[0-9a-f-]{36}$/.test(ad) ? ad : undefined;
  const { t, locale } = useI18n();
  const { me } = useSession();
  const { data, error, loading, offline, reload } = useLoad(() => api<Profile>(`/v1/spotlight/sponsors/profile/${encodeURIComponent(slug)}`), [slug, me?.user.id], 'sponsor-' + slug);
  // Website RR-145: one visit to a current sponsor's page for its monthly report (POST /v1/pages/views kind sponsor); the sponsor's own people are not counted.
  const loaded = data?.sponsor.slug;
  useEffect(() => { if (loaded) api('/v1/pages/views', { body: { kind: 'sponsor', slug: loaded } }).catch(() => {}); }, [loaded]);
  const b = data?.business;
  const c = data?.contact;
  return (
    <Screen testID="sponsor" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: data?.sponsor.name ?? t.sponsorProfile }} />
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && b ? <>
        <Eyebrow>{`${t.sponsorProfile} · ${data.sponsor.tier}`}</Eyebrow>
        <H1>{data.sponsor.name}</H1>
        <P muted>{[b.city, b.region].filter(Boolean).join(', ')}{b.verified ? ` · ${t.verified}` : ''}</P>
        {b.summary ? <P>{b.summary}</P> : null}
        {b.services ? <Card><Eyebrow>{t.services}</Eyebrow><P>{b.services}</P></Card> : null}
        {data.story ? <Card testID="sponsor-story"><Eyebrow>{t.sponsorStory}</Eyebrow><P>{data.story}</P></Card> : null}
        {c && (c.personName || c.phone || c.email) ? <Card testID="sponsor-contact"><Eyebrow>{t.sponsorContact}</Eyebrow>
          {c.personName ? <P>{[c.personName, c.personTitle].filter(Boolean).join(', ')}</P> : null}
          {c.phone ? <P accessibilityRole="link" onPress={() => Linking.openURL(`tel:${c.phone}`)}>{c.phone}</P> : null}
          {c.email ? <P accessibilityRole="link" onPress={() => Linking.openURL(`mailto:${c.email}`)}>{c.email}</P> : null}
        </Card> : null}
        {data.offers ? (data.offers.length ? <><H2>{t.sponsorOffers}</H2>{data.offers.map(o => <Card key={o.id} testID="sponsor-offer">
          <P style={{ fontWeight: '700' }}>{o.title}</P>{o.details ? <P>{o.details}</P> : null}{o.terms ? <P muted style={{ fontSize: 13 }}>{o.terms}</P> : null}
          {o.endsOn ? <P muted style={{ fontSize: 13 }}>{`${t.offerEnds} ${day(o.endsOn, locale)}`}</P> : null}</Card>)}</> : null)
          : data.offerCount ? <P muted testID="sponsor-offer-count">{`${t.sponsorOffersGuests} ${data.offerCount}`}</P> : null}
        {data.events.length ? <><H2>{t.sponsorEvents}</H2>{data.events.map(e => <Card key={e.id} testID="sponsor-event" onPress={() => router.push(`/events/${e.id}`)} label={e.title}>
          <Eyebrow>{dateTime(e.startsAt, locale, e.timeZone)}</Eyebrow><P style={{ fontWeight: '700' }}>{e.title}</P>{e.venueName ? <P muted>{e.venueName}</P> : null}</Card>)}</> : null}
        {data.listings.length ? <><H2>{t.productsTitle}</H2>{data.listings.map(l => <ListingCard key={l.id} l={l} own={!!me?.businesses.some(x => x.id === b.id)} />)}</> : null}
        {data.buttons.bookingUrl?.startsWith('https://') ? <Button title={t.bookOnline} onPress={() => Linking.openURL(data.buttons.bookingUrl!)} testID="sponsor-book" /> : null}
        {b.website?.startsWith('https://') ? <Button kind="line" title={t.website} onPress={() => Linking.openURL(b.website!)} /> : null}
        {data.memberPage ? <Button kind="line" title={t.openMemberPage} onPress={() => router.push(`/m/${data.sponsor.slug}`)} testID="sponsor-member-page" /> : null}
        {me?.businesses.some(x => x.id === b.id) ? null : <AskBusiness name={b.name} slug={data.sponsor.slug} sponsor adId={adId} />}
      </> : null}
    </Screen>
  );
}
