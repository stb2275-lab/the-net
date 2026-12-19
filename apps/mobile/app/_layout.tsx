import React, { useEffect, useState } from 'react';
import { AppState, View, Text } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider, useI18n } from '../src/lib/i18n';
import { SessionProvider, useSession } from '../src/lib/session';
import { biometricEnabled, unlock } from '../src/lib/biometric';
import { Button } from '../src/components/ui';
import { color } from '../src/theme';

function BiometricGate({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const { t } = useI18n();
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    if (!me) { setLocked(false); return; }
    biometricEnabled().then(on => { if (on) setLocked(true); });
    const sub = AppState.addEventListener('change', st => { if (st === 'background') biometricEnabled().then(on => on && setLocked(true)); });
    return () => sub.remove();
  }, [me]);
  if (!locked) return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: color.emerald950, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
      <Text style={{ fontFamily: 'Georgia', color: color.gold400, fontSize: 34, marginBottom: 24 }}>THE NET</Text>
      <Button title={t.unlock} onPress={async () => { if (await unlock(t.biometricPrompt)) setLocked(false); }} />
    </View>
  );
}

function Nav() {
  const { t } = useI18n();
  const { ready } = useSession();
  if (!ready) return <View style={{ flex: 1, backgroundColor: color.emerald950 }} />;
  const header = { headerStyle: { backgroundColor: color.emerald950 }, headerTintColor: color.gold400, headerTitleStyle: { color: color.ivory50, fontFamily: 'Georgia' }, headerBackTitle: t.back };
  return (
    <BiometricGate>
      <Stack screenOptions={{ ...header, contentStyle: { backgroundColor: color.ivory100 } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ title: t.signIn }} />
        <Stack.Screen name="exchange/ask/[id]" options={{ title: t.xaTitle }} />
        <Stack.Screen name="r/[token]" options={{ title: t.events }} />
        <Stack.Screen name="s/[token]" options={{ title: t.slTitle }} />
        <Stack.Screen name="testimonial/[token]" options={{ title: t.tqTitle }} />
        <Stack.Screen name="reset-password" options={{ title: t.pwTitle }} />
        <Stack.Screen name="verify-email" options={{ title: t.veTitle }} />
        <Stack.Screen name="compose" options={{ title: t.composeTitle, presentation: 'modal' }} />
        <Stack.Screen name="spotlight" options={{ title: t.spotlightOfMonth }} />
        <Stack.Screen name="scoreboard" options={{ title: t.sbTitle }} />
        <Stack.Screen name="communities" options={{ title: t.pubCmEyebrow }} />
        <Stack.Screen name="government-bids" options={{ title: t.pubBidEyebrow }} />
        <Stack.Screen name="grant-opportunities" options={{ title: t.pubGrantEyebrow }} />
        <Stack.Screen name="media" options={{ title: t.mdTitle }} />
        <Stack.Screen name="contact" options={{ title: t.ctEyebrow }} />
        <Stack.Screen name="about" options={{ title: t.abEyebrow }} />
        <Stack.Screen name="incubator/index" options={{ title: t.discoverIncubator }} />
        <Stack.Screen name="incubator/certificate/[code]" options={{ title: t.inCertTitle }} />
        <Stack.Screen name="workforce" options={{ title: t.discoverWorkforce }} />
        <Stack.Screen name="spotlight/ask/[id]" options={{ title: t.spotlightOfMonth }} />
        <Stack.Screen name="sponsors/index" options={{ title: t.spgEyebrow }} />
        <Stack.Screen name="sponsors/[slug]" options={{ title: t.sponsorProfile }} />
        <Stack.Screen name="c/[token]" options={{ title: t.businessCard }} />
        <Stack.Screen name="f/[token]" options={{ title: t.lqTitle }} />
        <Stack.Screen name="m/[slug]" options={{ title: '' }} />
        <Stack.Screen name="events/index" options={{ title: t.events }} />
        <Stack.Screen name="events/[id]" options={{ title: t.events }} />
        <Stack.Screen name="social/p/[id]" options={{ title: t.tabSocial }} />
        <Stack.Screen name="conversation/[id]" options={{ title: t.messagesTitle }} />
        <Stack.Screen name="business/revenue" options={{ title: t.revenue }} />
        <Stack.Screen name="business/referrals" options={{ title: t.referrals }} />
        <Stack.Screen name="business/card" options={{ title: t.businessCard }} />
        <Stack.Screen name="business/scan" options={{ title: t.scanQr }} />
        <Stack.Screen name="business/notifications" options={{ title: t.notifications }} />
        <Stack.Screen name="business/settings" options={{ title: t.settings }} />
        <Stack.Screen name="business/drafts" options={{ title: t.drafts }} />
        <Stack.Screen name="business/my-posts" options={{ title: t.mpTitle }} />
        <Stack.Screen name="business/events" options={{ title: t.myEvents }} />
        <Stack.Screen name="business/network" options={{ title: t.nwTitle }} />
        <Stack.Screen name="business/quote/[id]" options={{ title: t.nwTabQuotes }} />
        <Stack.Screen name="business/appeal/[id]" options={{ title: t.apTitle }} />
        <Stack.Screen name="business/bids" options={{ title: t.bdTitle }} />
        <Stack.Screen name="business/rooms" options={{ title: t.rmTitle }} />
        <Stack.Screen name="business/governance" options={{ title: t.gvTitle }} />
        <Stack.Screen name="business/leadership" options={{ title: t.ldTitle }} />
        <Stack.Screen name="business/payments" options={{ title: t.payTitle }} />
        <Stack.Screen name="business/sponsorship" options={{ title: t.sxTitle }} />
        <Stack.Screen name="business/whiteboard" options={{ title: t.wbTitle }} />
        <Stack.Screen name="business/workflows" options={{ title: t.wfTitle }} />
        <Stack.Screen name="business/interviews" options={{ title: t.ivTitle }} />
        <Stack.Screen name="business/library" options={{ title: t.lbTitle }} />
        <Stack.Screen name="business/profile" options={{ title: t.pfTitle }} />
        <Stack.Screen name="business/room/[id]" options={{ title: t.rmTitle }} />
        <Stack.Screen name="business/classroom" options={{ title: t.crTitle }} />
        <Stack.Screen name="business/incubator" options={{ title: t.ipTitle }} />
        <Stack.Screen name="business/course/[id]" options={{ title: t.crTitle }} />
        <Stack.Screen name="business/discussion/[id]" options={{ title: t.nwDiscussions }} />
        <Stack.Screen name="business/exchange/[id]" options={{ title: t.nwTabWanted }} />
        <Stack.Screen name="business/introductions" options={{ title: t.introductions }} />
        <Stack.Screen name="business/privacy" options={{ title: t.prTitle }} />
        <Stack.Screen name="business/saved" options={{ title: t.svTitle }} />
        <Stack.Screen name="business/offers" options={{ title: t.ofTitle }} />
        <Stack.Screen name="business/communities" options={{ title: t.cmTitle }} />
        <Stack.Screen name="business/community/[slug]" options={{ title: t.cmTitle }} />
        <Stack.Screen name="business/share-kit" options={{ title: t.skTitle }} />
        <Stack.Screen name="business/brand-kit" options={{ title: t.bkTitle }} />
        <Stack.Screen name="business/industry-reports" options={{ title: t.irTitle }} />
        <Stack.Screen name="business/promotion" options={{ title: t.wpTitle }} />
        <Stack.Screen name="business/members" options={{ title: t.mbTitle }} />
        <Stack.Screen name="business/database" options={{ title: t.dbTitle }} />
        <Stack.Screen name="business/publishing" options={{ title: t.pcTitle }} />
        <Stack.Screen name="business/shares" options={{ title: t.sharesTitle }} />
        <Stack.Screen name="business/bring-three" options={{ title: t.bringThree }} />
        <Stack.Screen name="business/hosting" options={{ title: t.hosting }} />
        <Stack.Screen name="business/host/[id]" options={{ title: t.hosting }} />
        <Stack.Screen name="business/on-my-site" options={{ title: t.menuOnMySite }} />
        <Stack.Screen name="business/launches" options={{ title: t.lchMenu }} />
        <Stack.Screen name="business/collaborations" options={{ title: t.clbTitle }} />
        <Stack.Screen name="business/networking" options={{ title: t.nkTitle }} />
        <Stack.Screen name="business/crm" options={{ title: t.crm }} />
        <Stack.Screen name="business/contact/[id]" options={{ title: t.contacts }} />
        <Stack.Screen name="business/store" options={{ title: t.storefront }} />
        <Stack.Screen name="business/numbers" options={{ title: t.businessNumbers }} />
        <Stack.Screen name="business/report/[id]" options={{ title: t.monthlyReports }} />
        <Stack.Screen name="business/grants" options={{ title: t.grants }} />
        <Stack.Screen name="business/grant-leads" options={{ title: t.grants }} />
        <Stack.Screen name="business/grant/[id]" options={{ title: t.grants }} />
        <Stack.Screen name="business/agents" options={{ title: t.aiAssistants }} />
        <Stack.Screen name="report" options={{ title: t.report, presentation: 'modal' }} />
        <Stack.Screen name="business/notification-settings" options={{ title: t.notifSettings }} />
        <Stack.Screen name="business/inquiries" options={{ title: t.inquiriesScreen }} />
        <Stack.Screen name="like-this" options={{ title: t.likeThis }} />
        <Stack.Screen name="office/index" options={{ title: t.officeFrom }} />
        <Stack.Screen name="office/[id]" options={{ title: t.officeFrom }} />
        <Stack.Screen name="business/weekly" options={{ title: t.weeklyOpen }} />
        <Stack.Screen name="business/agent/[key]" options={{ title: t.aiAssistants }} />
      </Stack>
    </BiometricGate>
  );
}

export default function Root() {
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <SessionProvider>
          <StatusBar style="light" />
          <Nav />
        </SessionProvider>
      </I18nProvider>
    </SafeAreaProvider>
  );
}
