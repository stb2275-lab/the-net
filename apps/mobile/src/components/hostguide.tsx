import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Card, H2, P, Button } from './ui';
import { useI18n } from '../lib/i18n';
import { color } from '../theme';

// Website RR-162: member-hosted events made self-explanatory. The same six steps and wording as STEPS, HostSteps, DoorList and FollowUp in
// apps/web/app/portal/events/page.tsx.
export type HostAttendee = { id: string; name: string | null; business: string | null; status: string; quantity: number; checkedInAt: string | null; followupConsent?: boolean; crmContactId?: string | null };
const KEYS = ['create', 'publish', 'invite', 'partner', 'checkin', 'follow'] as const;

export function HowHosting() {
  const { t } = useI18n();
  const tr = t as unknown as Record<string, string>;
  return <Card testID="how-hosting">
    <H2>{t.hgHowTitle}</H2>
    {KEYS.map((k, i) => <P key={k} testID="how-hosting-step" style={{ fontSize: 14 }}>{`${i + 1}. ${tr[`hgS_${k}`]}. ${tr[`hgD_${k}`]}`}</P>)}
  </Card>;
}

export function HostSteps({ e, sum, att, partners }: { e: { status: string; startsAt: string; endsAt?: string | null }; sum: { invited: number; going: number; noResponse: number };
  att: HostAttendee[]; partners: { approved: number; invited: number; regs: number } }) {
  const { t } = useI18n();
  const now = Date.now(); const started = Date.parse(e.startsAt) <= now; const ended = Date.parse(e.endsAt ?? e.startsAt) <= now;
  const confirmed = att.filter(a => a.status === 'confirmed'); const inn = confirmed.filter(a => a.checkedInAt);
  const follow = inn.filter(a => a.followupConsent);
  const live = e.status === 'published' || e.status === 'completed';
  const pn = (n: number) => (n === 1 ? t.hgP_partnerOne : t.hgP_partnerMany.replace('{n}', String(n)));
  const rows: [typeof KEYS[number], boolean, string][] = [
    ['create', true, t.hgP_created],
    ['publish', live, e.status === 'draft' ? t.hgP_draft : e.status === 'pending_approval' ? t.hgP_pending : e.status === 'canceled' ? t.hgP_canceled : ended && live ? t.hgP_ended : t.hgP_live],
    ['invite', sum.invited > 0, sum.invited > 0 ? t.hgP_invited.replace('{i}', String(sum.invited)).replace('{g}', String(sum.going)).replace('{w}', String(sum.noResponse)).replace('{r}', String(confirmed.length)) : ended && live ? t.hgP_inviteEnded : live ? t.hgP_inviteLive : t.hgP_inviteLater],
    ['partner', partners.approved > 0, partners.approved || partners.invited ? (partners.invited ? t.hgP_partnersInvited.replace('{n}', String(partners.invited)) : t.hgP_partners).replace('{a}', pn(partners.approved)).replace('{r}', String(partners.regs)) : ended && live ? t.hgP_partnerEndedNone : t.hgP_partnerOptional],
    ['checkin', inn.length > 0, started ? t.hgP_checked.replace('{c}', String(inn.length)).replace('{n}', String(confirmed.length)) : t.hgP_checkLater],
    ['follow', ended && follow.length > 0, ended ? (follow.length ? t.hgP_follow.replace('{n}', String(follow.length)) : t.hgP_followNone) : t.hgP_followLater],
  ];
  const tr = t as unknown as Record<string, string>;
  return <Card testID="host-steps">
    <H2>{t.hgStepsTitle}</H2>
    {rows.map(([k, done, d], i) => <View key={k} testID={`step-${k}`} accessibilityLabel={`${i + 1}. ${tr[`hgS_${k}`]}${done ? `, ${t.hgDone}` : ''}. ${d}`} style={{ marginBottom: 6 }}>
      <P style={{ fontSize: 14 }}>{`${i + 1}. ${tr[`hgS_${k}`]}${done ? ` · ${t.hgDone}` : ''}`}</P>
      <P muted style={{ fontSize: 13 }} testID={`step-${k}-detail`}>{d}</P>
    </View>)}
  </Card>;
}

export function DoorList({ att, onCheckIn, busy }: { att: HostAttendee[]; onCheckIn: (a: HostAttendee) => void; busy: string | null }) {
  const { t, locale } = useI18n();
  const confirmed = att.filter(a => a.status === 'confirmed');
  const time = (iso: string) => new Intl.DateTimeFormat(locale === 'es' ? 'es-US' : 'en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }).format(new Date(iso));
  return <Card testID="door-list">
    <H2>{t.doorTitle}</H2>
    <P muted style={{ fontSize: 13 }}>{t.doorNote}</P>
    {confirmed.length ? confirmed.map(a => <View key={a.id} testID="door-row" style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: color.ivory200 }}>
      <P style={{ fontSize: 14 }} testID="door-name">{`${a.name ?? t.guest}${a.business ? `, ${a.business}` : ''}${a.quantity > 1 ? ` ${t.doorSeats.replace('{n}', String(a.quantity))}` : ''}`}</P>
      {a.checkedInAt ? <P muted style={{ fontSize: 13 }} testID="door-checked">{t.doorChecked.replace('{time}', time(a.checkedInAt))}</P>
        : <Button small kind="line" title={t.doorCheckIn} busy={busy === a.id} onPress={() => onCheckIn(a)} testID="door-check-in" />}
    </View>) : <P muted testID="door-none">{t.doorNone}</P>}
  </Card>;
}

export function FollowUp({ att }: { att: HostAttendee[] }) {
  const { t } = useI18n();
  const came = att.filter(a => a.status === 'confirmed' && a.checkedInAt);
  const yes = came.filter(a => a.followupConsent);
  return <Card testID="follow-up">
    <H2>{t.fuTitle}</H2>
    <P muted style={{ fontSize: 13 }} testID="follow-up-note">{t.fuNote.replace('{c}', String(came.length)).replace('{y}', String(yes.length))}</P>
    {yes.map(a => <View key={a.id} testID="follow-up-row" style={{ paddingVertical: 4 }}>
      <P style={{ fontSize: 14 }}>{`${a.name ?? t.guest}${a.business ? `, ${a.business}` : ''}`}</P>
      {a.crmContactId ? <Button small kind="line" title={t.fuOpen} onPress={() => router.push(`/business/contact/${a.crmContactId}`)} testID="follow-up-open" /> : <P muted style={{ fontSize: 13 }}>{t.fuNotInCrm}</P>}
    </View>)}
  </Card>;
}

// Website RR-184 (Steven, 19 Dec 2026): a member event is for collaboration. Members announce it, invite each other and co-host it;
// people who want to come contact the host. The five steps and their progress, as MEMBER_STEPS and MemberSteps on the website.
const MKEYS = ['post', 'partner', 'invite', 'share', 'contact'] as const;
export function HowMemberEvents() {
  const { t } = useI18n();
  const tr = t as unknown as Record<string, string>;
  return <Card testID="how-hosting">
    <H2>{t.hmTitle}</H2>
    <P style={{ fontSize: 14 }} testID="how-member-intro">{t.hmIntro}</P>
    {MKEYS.map((k, i) => <P key={k} testID="how-hosting-step" style={{ fontSize: 14 }}>{`${i + 1}. ${tr[`hmS_${k}`]}. ${tr[`hmD_${k}`]}`}</P>)}
  </Card>;
}

export function MemberSteps({ e, sum, partners }: { e: { id: string; status: string; startsAt: string; endsAt?: string | null }; sum: { invited: number; going: number; noResponse: number }; partners: { approved: number; invited: number } }) {
  const { t } = useI18n();
  const tr = t as unknown as Record<string, string>;
  const live = e.status === 'published' || e.status === 'completed';
  const over = live && Date.parse(e.endsAt ?? e.startsAt) <= Date.now();
  const rows: [typeof MKEYS[number], boolean, string][] = [
    ['post', live, e.status === 'draft' ? t.hgP_draft : e.status === 'pending_approval' ? t.hmP_pending : e.status === 'canceled' ? t.hgP_canceled : over ? t.hmP_ended : t.hmP_live],
    ['partner', partners.approved > 0, partners.approved || partners.invited ? (partners.approved === 1 ? t.hmP_cohostOne : t.hmP_cohosts.replace('{n}', String(partners.approved))) + (partners.invited ? t.hmP_cohostsInvited.replace('{n}', String(partners.invited)) : '') : over ? t.hmP_cohostEndedNone : t.hmP_cohostNone],
    ['invite', sum.invited > 0, sum.invited > 0 ? t.hmP_invited.replace('{i}', String(sum.invited)).replace('{g}', String(sum.going)).replace('{w}', String(sum.noResponse)) : over ? t.hgP_inviteEnded : live ? t.hgP_inviteLive : t.hgP_inviteLater],
    ['share', live, live ? t.hmP_share.replace('{link}', `/events/${e.id}`) : t.hmP_shareLater],
    ['contact', true, t.hmP_contact],
  ];
  return <Card testID="member-steps">
    <H2>{t.hgStepsTitle}</H2>
    {rows.map(([k, done, d], i) => <View key={k} testID={`mstep-${k}`} accessibilityLabel={`${i + 1}. ${tr[`hmS_${k}`]}${done ? `, ${t.hgDone}` : ''}. ${d}`} style={{ marginBottom: 6 }}>
      <P style={{ fontSize: 14 }}>{`${i + 1}. ${tr[`hmS_${k}`]}${done ? ` · ${t.hgDone}` : ''}`}</P>
      <P muted style={{ fontSize: 13 }} testID={`mstep-${k}-detail`}>{d}</P>
    </View>)}
  </Card>;
}
