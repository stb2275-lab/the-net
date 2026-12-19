import React from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Screen, H1, P, Notice, Button, Card } from './ui';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { fullAccess } from '../lib/viewer';
import { WEB_URL } from '../lib/config';

// Website RR-195 (click test W-01, Steven 19 December 2026 03:07 UTC: membership is paid): until the first dues are paid, or the office
// lets the business in, only the pages needed to finish joining open; every other member tool says how to finish joining.
export function FinishJoining() {
  const { t } = useI18n();
  const { me, business } = useSession();
  if (!me || fullAccess(me)) return null;
  const st = business?.membershipStatus ?? '';
  const why = ['suspended', 'lapsed', 'canceled', 'rejected'].includes(st) ? t.fjClosed : t.fjApplied;
  return (
    <Card testID="finish-joining">
      <P style={{ fontWeight: '700' }}>{why}</P>
      <Button small title={t.fjGo} onPress={() => Linking.openURL(`${WEB_URL}/join/pay`)} testID="finish-joining-pay" />
      <P muted style={{ fontSize: 13 }}>{t.fjKeep}</P>
      {/* Website RR-223: a company joining as a sponsor skips dues; the sponsor package includes membership. */}
      <P style={{ fontSize: 13 }} testID="pay-sponsor-instead">{t.fjSponsor}</P>
      <Button small kind="line" title={t.fjSponsorGo} onPress={() => router.push('/business/sponsorship')} testID="pay-sponsor-go" />
    </Card>
  );
}

// Click test pass 1, M-01: My Business screens are for signed-in members. Signed out, a screen shows Sign in instead of loading (some
// crashed on a missing business, others asked the API for businessId=undefined). Screens that work on one business also need one.
// openToUnpaid: the screen is one of those an applicant who has not paid may use (notifications, profile, incubator, payments, appeal).
export function withMember<P extends object>(Inner: React.ComponentType<P>, needsBusiness: boolean, openToUnpaid = false) {
  function Gated(props: P) {
    const { t } = useI18n();
    const { me, business } = useSession();
    if (!me) return (
      <Screen testID="member-gate" edges={['bottom']}>
        <H1>{t.businessTitle}</H1>
        <P muted>{t.errorSignIn}</P>
        <Button title={t.signIn} onPress={() => router.push('/sign-in')} testID="gate-sign-in" />
      </Screen>
    );
    if (needsBusiness && !business) return <Screen testID="member-gate" edges={['bottom']}><Notice testID="gate-no-business">{t.noBusiness}</Notice></Screen>;
    if (!openToUnpaid && !fullAccess(me)) return (
      <Screen testID="member-tool-closed" edges={['bottom']}>
        <H1>{t.fjTitle}</H1>
        <FinishJoining />
        <P>{t.fjBody}</P>
        <Button kind="line" title={t.fjBack} onPress={() => router.push('/business')} testID="member-tool-back" />
      </Screen>
    );
    return <Inner {...props} />;
  }
  Gated.displayName = `withMember(${Inner.displayName ?? Inner.name ?? 'Screen'})`;
  return Gated;
}
