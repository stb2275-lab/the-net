import React from 'react';
import { router } from 'expo-router';
import { Screen, H1, P, Notice, Button } from './ui';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';

// Click test pass 1, M-01: My Business screens are for signed-in members. Signed out, a screen shows Sign in instead of loading (some
// crashed on a missing business, others asked the API for businessId=undefined). Screens that work on one business also need one.
export function withMember<P extends object>(Inner: React.ComponentType<P>, needsBusiness: boolean) {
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
    return <Inner {...props} />;
  }
  Gated.displayName = `withMember(${Inner.displayName ?? Inner.name ?? 'Screen'})`;
  return Gated;
}
