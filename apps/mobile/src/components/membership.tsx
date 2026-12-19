import React from 'react';
import { Linking, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Eyebrow, H2, Notice, P } from './ui';
import { WEB_URL } from '../lib/config';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { day, longDay, money } from '../lib/format';
import { color } from '../theme';
import { statusMeaning } from '../lib/statusmeaning';

type Grace = { pastDueSince: string; lastDay: string };
export type Membership = { status: string; plan: { name: string; priceCents: number | null; interval: string | null } | null; paidThrough: string | null;
  currentPeriodEnd: string | null; grace: Grace | null; cancelAtPeriodEnd: boolean; autoRenew?: boolean; onCardSubscription?: boolean; complimentary: { until: string | null } | null; sponsorship?: { tier: string; endsOn: string } | null };

export const useMembership = (biz: string | undefined) =>
  useLoad(() => biz ? api<{ membership: Membership | null }>(`/v1/membership/status?businessId=${biz}`).then(r => r.membership) : Promise.resolve(null), [biz]);
type Application = { id: string; status: string; submittedAt: string; paidAt?: string | null };
const useApplications = (biz: string) => useLoad(() => api<{ applications: Application[] }>(`/v1/membership/status?businessId=${biz}`).then(r => r.applications ?? []), [biz], `mbs-apps-${biz}`);

// Website RR-126 (S25-0569): a member in the dues grace period sees since when dues are past due and the last day of the grace period.
export function GraceNotice({ biz }: { biz: string }) {
  const { t, locale } = useI18n();
  const g = useMembership(biz).data?.grace;
  if (!g) return null;
  return <Notice testID="dues-grace-notice">{t.mbsGraceNotice.replace('{since}', day(g.pastDueSince, locale)).replace('{last}', day(g.lastDay, locale))}{' '}
    <Text accessibilityRole="link" style={{ textDecorationLine: 'underline', fontWeight: '700' }} onPress={() => router.push('/business/settings')}>{t.mbsTitle}</Text></Notice>;
}

/** The membership of the selected business, the same rows as the website's Settings, Membership tab. */
export function MembershipCard({ biz, name }: { biz: string; name: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data: m, loading } = useMembership(biz);
  const apps = useApplications(biz).data ?? [];
  if (loading && !m) return null;
  const amt = (c: number | null, i: string | null) => c == null ? t.mbsAmountTbd : `${money(c, locale)} ${i === 'year' ? t.mbsPerYear : i === 'month' ? t.mbsPerMonth : t.mbsOneTime}`;
  const d = (s: string) => longDay(s.slice(0, 10), locale);
  return (
    <Card testID="membership">
      <Eyebrow>{t.mbsTitle}</Eyebrow>
      <H2>{name}</H2>
      {m ? <>
        <P testID="mbs-status">{`${t.mbsStatus}: ${tx[`mbsSt_${m.status}`] ?? m.status.replace(/_/g, ' ')}`}</P>
        {statusMeaning(t, 'membership', m.status) ? <P muted style={{ fontSize: 13 }} testID="status-meaning">{statusMeaning(t, 'membership', m.status)}</P> : null}
        {/* Website RR-226: a membership that comes with a sponsorship says so instead of a level. */}
        {m.sponsorship ? <P testID="membership-sponsored">{`${t.mbsSponsoredLabel}: ${t.mbsSponsored.replace('{tier}', m.sponsorship.tier).replace('{d}', longDay(m.sponsorship.endsOn, locale))}`}</P>
          : <P>{`${t.mbsType}: ${m.plan ? `${m.plan.name} · ${amt(m.plan.priceCents, m.plan.interval)}` : t.mbsNotChosen}`}</P>}
        {m.paidThrough ? <P>{`${t.mbsPaidThrough}: ${d(m.paidThrough)}`}</P> : null}
        {m.grace ? <P testID="dues-grace" style={{ color: color.emerald950 }}>{`${t.mbsGrace}: ${t.mbsGraceRow.replace('{since}', day(m.grace.pastDueSince, locale)).replace('{last}', day(m.grace.lastDay, locale))}`}</P> : null}
        {/* Website RR-224: monthly (or yearly) dues renew on the card through Stripe, in test mode. */}
        {m.onCardSubscription ? <P testID="dues-renewal">{`${t.mbsRenewal}: ${m.autoRenew ? (m.plan?.interval === 'year' ? t.mbsRenewYear : t.mbsRenewMonth) : t.mbsRenewStopped}`}</P> : null}
        {m.cancelAtPeriodEnd && m.status !== 'canceled' ? <P muted testID="membership-ending">{m.paidThrough ? t.mbsEndsAfter.replace('{d}', d(m.paidThrough)) : t.mbsCancelAtEnd}</P> : null}
        <Text accessibilityRole="link" testID="mbs-payments" style={{ textDecorationLine: 'underline', marginTop: 6 }} onPress={() => router.push('/business/payments')}>{t.mbsPayments}</Text>
      </> : <P muted testID="mbs-none">{t.mbsNone}</P>}
      {apps.length ? <>
        <Eyebrow>{t.mbsApplications}</Eyebrow>
        {apps.map(a => <View key={a.id} testID="mbs-application" style={{ marginBottom: 6 }}>
          <P>{`${t.mbsApplied.replace('{date}', day(a.submittedAt.slice(0, 10), locale))} · ${tx[`apSt_${a.status}`] ?? a.status.replace(/_/g, ' ')}`}</P>
          {statusMeaning(t, 'application', a.status) ? <P muted style={{ fontSize: 13 }} testID="status-meaning">{statusMeaning(t, 'application', a.status)}</P> : null}
          {/* Website RR-185: membership is paid at sign-up. An open application without payment pays its first dues on the website (Stripe's page). */}
          {['submitted', 'under_review'].includes(a.status) ? (a.paidAt ? <P testID="mbs-paid">{t.mbsPaidOn.replace('{date}', day(a.paidAt.slice(0, 10), locale))}</P>
            : <><P muted style={{ fontSize: 13 }} testID="mbs-pay-note">{t.mbsPayNote}</P>
              <Button small kind="gold" title={t.mbsPayDues} onPress={() => Linking.openURL(`${WEB_URL}/join/pay`)} testID="mbs-pay" /></>) : null}
        </View>)}
      </> : null}
    </Card>
  );
}
