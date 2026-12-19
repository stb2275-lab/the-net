import React from 'react';
import { router, type Href } from 'expo-router';
import { View } from 'react-native';
import { Screen, H1, P, ListItem, Button, Chip, Row, Notice, Eyebrow } from '../../src/components/ui';
import { useI18n } from '../../src/lib/i18n';
import { fullAccess } from '../../src/lib/viewer';
import { FinishJoining } from '../../src/components/membergate';
import { useSession } from '../../src/lib/session';
import { GettingStarted } from '../../src/components/gettingstarted';
import { GraceNotice } from '../../src/components/membership';
import { EndedExport } from '../../src/components/endedexport';
import { SponsorRenewalNotice } from '../../src/components/sponsorrenewal';
import { WeeklyPromotion } from '../../src/components/weeklypromotion';

// My Business: the member's CRM-side tools on the phone, per the specification's fifth tab.
// The menu follows the website's member menu (website RR-167, SideNav PORTAL): the same eight groups in the same order, each entry
// with the website's one-line description where it has one. Entries only the phone has sit in the nearest group.
type Entry = [key: string, title: string, route: Href, needsBusiness: boolean];
const MENU: [string, Entry[]][] = [
  ['start', [['notifications', 'notifications', '/business/notifications', false], ['saved', 'svTitle', '/business/saved', true], ['weekly', 'weeklyTitle', '/business/weekly', true], ['office', 'officeTitle', '/office', true]]],
  ['page', [['profile', 'pfTitle', '/business/profile', true], ['card', 'businessCard', '/business/card', true], ['brand-kit', 'bkTitle', '/business/brand-kit', true], ['promotion', 'wpTitle', '/business/promotion', true],
    ['store', 'storefront', '/business/store', true], ['inquiries', 'inquiriesScreen', '/business/inquiries', true], ['publishing', 'pcTitle', '/business/publishing', true], ['my-posts', 'mpTitle', '/business/my-posts', false], ['drafts', 'drafts', '/business/drafts', false]]],
  ['members', [['members', 'mbTitle', '/business/members', true], ['database', 'dbTitle', '/business/database', true], ['networking', 'nkTitle', '/business/networking', true], ['introductions', 'introductions', '/business/introductions', true], ['referrals', 'referrals', '/business/referrals', true],
    ['bring-three', 'bringThree', '/business/bring-three', true], ['network', 'nwTitle', '/business/network', true], ['offers', 'ofTitle', '/business/offers', true], ['share-kit', 'skTitle', '/business/share-kit', true], ['rooms', 'rmTitle', '/business/rooms', true],
    ['shares', 'sharesTitle', '/business/shares', true], ['communities', 'cmTitle', '/business/communities', true], ['collaborations', 'clbTitle', '/business/collaborations', true]]],
  ['events', [['hosting', 'hosting', '/business/hosting', true], ['events', 'myEvents', '/business/events', false], ['on-my-site', 'menuOnMySite', '/business/on-my-site', true], ['launches', 'lchMenu', '/business/launches', false], ['classroom', 'crTitle', '/business/classroom', true], ['incubator', 'ipTitle', '/business/incubator', false],
    ['interviews', 'ivTitle', '/business/interviews', true], ['library', 'lbTitle', '/business/library', true], ['whiteboard', 'wbTitle', '/business/whiteboard', true]]],
  ['run', [['crm', 'crm', '/business/crm', true], ['workflows', 'wfTitle', '/business/workflows', true], ['agents', 'aiAssistants', '/business/agents', false], ['revenue', 'revenue', '/business/revenue', true],
    ['numbers', 'businessNumbers', '/business/numbers', true], ['industry-reports', 'irTitle', '/business/industry-reports', true],
    ['workforce', 'discoverWorkforce', '/workforce', false], ['scan', 'scanQr', '/business/scan', false]]],
  ['funding', [['grants', 'grants', '/business/grants', true], ['bids', 'bdTitle', '/business/bids', true], ['sponsorship', 'sxTitle', '/business/sponsorship', true]]],
  ['assoc', [['governance', 'gvTitle', '/business/governance', true], ['leadership', 'ldTitle', '/business/leadership', true]]],
  ['account', [['settings', 'settings', '/business/settings', false], ['payments', 'payTitle', '/business/payments', true]]],
];

// Website RR-195: an applicant who has not paid sees only the pages needed to finish joining; the office inbox shows only to office staff.
const UNPAID_OPEN = ['notifications', 'profile', 'incubator', 'settings', 'payments', 'sponsorship'];

export default function BusinessTab() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me, business, setBusinessId } = useSession();
  const full = fullAccess(me); const staff = !!me && me.adminRoles.length > 0;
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
      <FinishJoining />
      <EndedExport />
      {business ? <SponsorRenewalNotice key={'sr' + business.id} biz={business.id} /> : null}
      {business ? <GraceNotice key={'g' + business.id} biz={business.id} /> : null}
      {business ? <GettingStarted key={business.id} biz={business.id} /> : null}
      <WeeklyPromotion key={'wp' + (business?.id ?? '')} />
      {MENU.map(([group, items]) => {
        const shown = items.filter(([key, , , needsBiz]) => (!needsBiz || business) && (key !== 'office' || staff) && (full || UNPAID_OPEN.includes(key)));
        return shown.length ? <View key={group} testID={`menu-group-${group}`}>
          <Eyebrow>{tx[`navG_${group}`]}</Eyebrow>
          {shown.map(([key, title, route]) => <ListItem key={key} testID={`menu-${key}`} title={tx[title]!} subtitle={tx[`navH_${key}`]} onPress={() => router.push(route)} />)}
        </View> : null;
      })}
    </Screen>
  );
}
