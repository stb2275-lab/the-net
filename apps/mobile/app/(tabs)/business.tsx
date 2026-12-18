import React from 'react';
import { router } from 'expo-router';
import { Screen, H1, P, ListItem, Button, Chip, Row, Notice, Eyebrow } from '../../src/components/ui';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { GettingStarted } from '../../src/components/gettingstarted';
import { GraceNotice } from '../../src/components/membership';
import { EndedExport } from '../../src/components/endedexport';
import { SponsorRenewalNotice } from '../../src/components/sponsorrenewal';
import { WeeklyPromotion } from '../../src/components/weeklypromotion';

// My Business: the member's CRM-side tools on the phone, per the specification's fifth tab.
export default function BusinessTab() {
  const { t } = useI18n();
  const { me, business, setBusinessId } = useSession();
  if (!me) return (
    <Screen testID="business-signed-out">
      <H1>{t.businessTitle}</H1>
      <P muted>{t.errorSignIn}</P>
      <Button testID="business-sign-in" title={t.signIn} onPress={() => router.push('/sign-in')} />
      <ListItem title={t.settings} onPress={() => router.push('/business/settings')} testID="menu-settings" />
    </Screen>
  );
  return (
    <Screen testID="business">
      <H1>{t.businessTitle}</H1>
      <Eyebrow>{me.user.displayName}</Eyebrow>
      {me.businesses.length > 1 ? <Row style={{ marginBottom: 12 }}>{me.businesses.map(b => <Chip key={b.id} label={b.name} active={business?.id === b.id} onPress={() => setBusinessId(b.id)} />)}</Row> : null}
      {business ? <P testID="business-name" style={{ fontWeight: '700' }}>{business.name}</P> : <Notice testID="no-business">{t.noBusiness}</Notice>}
      <EndedExport />
      {business ? <SponsorRenewalNotice key={'sr' + business.id} biz={business.id} /> : null}
      {business ? <GraceNotice key={'g' + business.id} biz={business.id} /> : null}
      {business ? <GettingStarted key={business.id} biz={business.id} /> : null}
      <WeeklyPromotion key={'wp' + (business?.id ?? '')} />
      {business ? <>
        <ListItem testID="menu-crm" title={t.crm} onPress={() => router.push('/business/crm')} />
        <ListItem testID="menu-store" title={t.storefront} onPress={() => router.push('/business/store')} />
        <ListItem testID="menu-grants" title={t.grants} onPress={() => router.push('/business/grants')} />
        <ListItem testID="menu-numbers" title={t.businessNumbers} onPress={() => router.push('/business/numbers')} />
        <ListItem testID="menu-inquiries" title={t.inquiriesScreen} onPress={() => router.push('/business/inquiries')} />
        <ListItem testID="menu-weekly" title={t.weeklyTitle} onPress={() => router.push('/business/weekly')} />
        <ListItem testID="menu-office" title={t.officeTitle} onPress={() => router.push('/office')} />
        <ListItem testID="menu-revenue" title={t.revenue} onPress={() => router.push('/business/revenue')} />
        <ListItem testID="menu-referrals" title={t.referrals} onPress={() => router.push('/business/referrals')} />
        <ListItem testID="menu-network" title={t.nwTitle} onPress={() => router.push('/business/network')} />
        <ListItem testID="menu-classroom" title={t.crTitle} onPress={() => router.push('/business/classroom')} />
        <ListItem testID="menu-bids" title={t.bdTitle} onPress={() => router.push('/business/bids')} />
        <ListItem testID="menu-rooms" title={t.rmTitle} onPress={() => router.push('/business/rooms')} />
        <ListItem testID="menu-governance" title={t.gvTitle} onPress={() => router.push('/business/governance')} />
        <ListItem testID="menu-leadership" title={t.ldTitle} onPress={() => router.push('/business/leadership')} />
        <ListItem testID="menu-sponsorship" title={t.sxTitle} onPress={() => router.push('/business/sponsorship')} />
        <ListItem testID="menu-payments" title={t.payTitle} onPress={() => router.push('/business/payments')} />
        <ListItem testID="menu-whiteboard" title={t.wbTitle} onPress={() => router.push('/business/whiteboard')} />
        <ListItem testID="menu-workflows" title={t.wfTitle} onPress={() => router.push('/business/workflows')} />
        <ListItem testID="menu-interviews" title={t.ivTitle} onPress={() => router.push('/business/interviews')} />
        <ListItem testID="menu-library" title={t.lbTitle} onPress={() => router.push('/business/library')} />
        <ListItem testID="menu-profile" title={t.pfTitle} onPress={() => router.push('/business/profile')} />
        <ListItem testID="menu-introductions" title={t.introductions} onPress={() => router.push('/business/introductions')} />
        <ListItem testID="menu-saved" title={t.svTitle} onPress={() => router.push('/business/saved')} />
        <ListItem testID="menu-offers" title={t.ofTitle} onPress={() => router.push('/business/offers')} />
        <ListItem testID="menu-communities" title={t.cmTitle} onPress={() => router.push('/business/communities')} />
        <ListItem testID="menu-share-kit" title={t.skTitle} onPress={() => router.push('/business/share-kit')} />
        <ListItem testID="menu-members" title={t.mbTitle} onPress={() => router.push('/business/members')} />
        <ListItem testID="menu-publishing" title={t.pcTitle} onPress={() => router.push('/business/publishing')} />
        <ListItem testID="menu-shares" title={t.sharesTitle} onPress={() => router.push('/business/shares')} />
        <ListItem testID="menu-networking" title={t.nkTitle} onPress={() => router.push('/business/networking')} />
        <ListItem testID="menu-bring-three" title={t.bringThree} onPress={() => router.push('/business/bring-three')} />
        <ListItem testID="menu-hosting" title={t.hosting} onPress={() => router.push('/business/hosting')} />
        <ListItem testID="menu-on-my-site" title={t.menuOnMySite} onPress={() => router.push('/business/on-my-site')} />
        <ListItem testID="menu-card" title={t.businessCard} onPress={() => router.push('/business/card')} />
        <ListItem testID="menu-brand-kit" title={t.bkTitle} onPress={() => router.push('/business/brand-kit')} />
        <ListItem testID="menu-promotion" title={t.wpTitle} onPress={() => router.push('/business/promotion')} />
        <ListItem testID="menu-industry-reports" title={t.irTitle} onPress={() => router.push('/business/industry-reports')} />
      </> : null}
      <ListItem testID="menu-agents" title={t.aiAssistants} onPress={() => router.push('/business/agents')} />
      <ListItem testID="menu-scan" title={t.scanQr} onPress={() => router.push('/business/scan')} />
      <ListItem testID="menu-events" title={t.myEvents} onPress={() => router.push('/business/events')} />
      <ListItem testID="menu-my-posts" title={t.mpTitle} onPress={() => router.push('/business/my-posts')} />
      <ListItem testID="menu-drafts" title={t.drafts} onPress={() => router.push('/business/drafts')} />
      <ListItem testID="menu-notifications" title={t.notifications} onPress={() => router.push('/business/notifications')} />
      <ListItem testID="menu-settings" title={t.settings} onPress={() => router.push('/business/settings')} />
    </Screen>
  );
}
