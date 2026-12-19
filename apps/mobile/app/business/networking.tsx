import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { PageIntro } from '../../src/components/pageintro';
import { Screen, H2, P, Eyebrow, Chip, Row, Card, Button, Notice, LoadState } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { day, dateTime } from '../../src/lib/format';
import type { Strings } from '../../src/lib/strings';
import { MembersLine } from '../../src/components/membersline';
import { withMember } from '../../src/components/membergate';

// Website RR-151 (C21-0127, C21-0128): the networking dashboard and this week's networking plan for one business,
// on GET /v1/networking/overview and /v1/networking/weekly. Buttons open the phone's own introduction, referral and one-to-one screens.
type Pending = { id: string; status: string; createdAt: string; what: string; link: string; requester: string; target: string; connector: string | null };
type Overview = {
  introductions: { waitingOnYou: Pending[]; waitingOnOthers: Pending[] };
  relationships: { businessId: string; name: string; slug: string; lastContact: string | null; introductions: number; meetings: number; referralsSent: number; referralsReceived: number; rooms: number }[];
  referrals: { sentOpen: number; sentWon: number; sentTotal: number; receivedOpen: number; receivedWon: number; receivedTotal: number };
  collaboration: { rooms: { id: string; name: string; kind: string; status: string; joinedAt: string; businesses: number; link: string }[]; meetingsHeld: { id: string; with: string; at: string | null }[] };
};
type Weekly = {
  weekStart: string; weekEnd: string;
  suggestions: { businessId: string; name: string; slug: string; city: string | null; industry: string | null; reasons: string[] }[];
  introductionsToAnswer: Pending[];
  referralFollowUps: { id: string; number: string; prospect: string; stage: string; followUpDate: string | null; what: string; link: string }[];
  events: { id: string; title: string; startsAt: string; place: string | null; link: string }[];
  reconnect: { businessId: string; name: string; slug: string; lastContact: string }[];
};

/** The API writes each pending introduction in English; the phone says the same thing in the member's language from the same fields. */
export function pendingText(t: Strings, p: Pending, waitingOnYou: boolean) {
  if (waitingOnYou) return p.link.endsWith('tab=make') ? t.nkAskedYou.replace('{a}', p.requester).replace('{b}', p.target) : t.nkIntroduced.replace('{a}', p.requester);
  return p.status === 'introduced' ? t.nkWaitTarget.replace('{b}', p.target) : t.nkWaitConnector.replace('{c}', p.connector ?? t.nkOffice).replace('{b}', p.target);
}
export function reasonText(t: Strings, r: string) {
  const m = /^Same (industry|city): (.+)$/.exec(r);
  if (m) return (m[1] === 'industry' ? t.nkR_industryX : t.nkR_cityX).replace('{x}', m[2]!);
  const k: Record<string, string> = { 'Same industry': t.nkR_industry, 'Says it is looking for what you offer': t.nkR_wants, 'Offers what you say you are looking for': t.nkR_offers,
    'New member this month': t.nkR_new, 'Verified business information': t.nkR_verified };
  return k[r] ?? r;
}
// Website RR-176: Find business relationships (GET /v1/networking/relationships). Six kinds, each with one plain rule; matches use only what member
// businesses wrote on their own profiles and listings. The API writes each reason in English; the phone says the same in the member's language.
const KINDS = ['customers', 'suppliers', 'subcontracting', 'joint_marketing', 'professional_services', 'purchasing'] as const;
type Kind = typeof KINDS[number];
type Finder = { type: Kind; missing: string | null; total?: number; matches: { businessId: string; name: string; slug: string; city: string | null; industry: string | null; reasons: string[] }[] };
export function relReason(t: Strings, r: string) {
  const x = (re: RegExp) => re.exec(r)?.[1];
  let v: string | undefined;
  if ((v = x(/^Says it is looking for: (.+)$/))) return t.rlR_lookingFor.replace('{x}', v);
  if ((v = x(/^Offers what you are looking for: (.+)$/))) return t.rlR_offersWanted.replace('{x}', v);
  if ((v = x(/^Sells to the same customers: (.+)$/))) return t.rlR_sameTarget.replace('{x}', v);
  if ((v = x(/^Industry: (.+)$/))) return t.rlR_industry.replace('{x}', v);
  if ((v = x(/^(\d+) products? or services? listed$/))) return v === '1' ? t.rlR_ps1 : t.rlR_psN.replace('{n}', v);
  if ((v = x(/^(\d+) products? listed$/))) return v === '1' ? t.rlR_products1 : t.rlR_productsN.replace('{n}', v);
  if ((v = x(/^(\d+) services? listed$/))) return v === '1' ? t.rlR_services1 : t.rlR_servicesN.replace('{n}', v);
  const k: Record<string, string> = { 'Describes itself as a supplier, wholesaler or distributor': t.rlR_supplier, 'Says it gives or takes subcontract work': t.rlR_sub,
    'Same industry and lists its qualifications': t.rlR_sameQual, 'Different industry, so you are not competing': t.rlR_diffInd, 'Open to partnerships': t.rlR_partners,
    'Offers professional services such as consulting, accounting, legal or insurance': t.rlR_prof, 'Sells to other businesses': t.rlR_b2b };
  return k[r] ?? reasonText(t, r);
}

function followText(t: Strings, f: Weekly['referralFollowUps'][number]) {
  const r = /^Referral from (.+): update its stage or follow up\.$/.exec(f.what); if (r) return t.nkFollowReceived.replace('{x}', r[1]!);
  const s = /^Referral you sent to (.+) is still waiting to be accepted\.$/.exec(f.what); if (s) return t.nkFollowSent.replace('{x}', s[1]!);
  return f.what;
}

function Networking() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me, business } = useSession();
  const p = useLocalSearchParams<{ tab?: string; biz?: string; type?: string }>();
  const biz = me?.businesses.find(b => b.id === p.biz)?.id ?? business?.id;
  const [tab, setTab] = useState<'overview' | 'weekly' | 'find'>(p.tab === 'weekly' ? 'weekly' : p.tab === 'find' ? 'find' : 'overview');
  const [kind, setKind] = useState<Kind>(KINDS.includes(p.type as Kind) ? p.type as Kind : 'customers');
  const { data, error, loading, offline, reload } = useLoad(async () => tab === 'overview' ? { o: await api<Overview>(`/v1/networking/overview?businessId=${biz}`) }
    : tab === 'weekly' ? { w: await api<Weekly>(`/v1/networking/weekly?businessId=${biz}`) }
    : { f: await api<Finder>(`/v1/networking/relationships?businessId=${biz}&type=${kind}`) }, [biz, tab, kind], `networking-${biz}-${tab}-${kind}`);
  if (!biz) return <Screen testID="networking" edges={['bottom']}><Notice>{t.noBusiness}</Notice></Screen>;
  const when = (iso: string | null) => (iso ? day(iso, locale) : t.nkNotRecorded);
  const longDay = (d: string) => new Intl.DateTimeFormat(locale === 'es' ? 'es-US' : 'en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d + 'T12:00:00Z'));
  const ask = (id: string, name: string) => router.push({ pathname: '/business/introductions', params: { tab: 'ask', to: id, toName: name } });
  const refer = (id: string, name: string) => router.push({ pathname: '/business/referrals', params: { to: id, toName: name } });
  const meet = (id: string, name: string) => router.push({ pathname: '/business/network', params: { tab: 'meetings', to: id, toName: name } });
  const intro = (r: Pending) => router.push({ pathname: '/business/introductions', params: { tab: r.link.endsWith('tab=make') ? 'make' : 'mine' } });
  const pending = (rows: Pending[], mine: boolean, empty: string) => rows.length ? rows.map(r => <Card key={r.id} testID="net-pending" onPress={() => intro(r)} label={pendingText(t, r, mine)}>
    <P style={{ fontWeight: '700' }}>{pendingText(t, r, mine)}</P><P muted style={{ fontSize: 13 }}>{`${t.nkAsked} ${when(r.createdAt)}`}</P></Card>) : <P muted>{empty}</P>;
  const o = data && 'o' in data ? data.o : null; const w = data && 'w' in data ? data.w : null; const f = data && 'f' in data && data.f?.type === kind ? data.f : null;
  return (
    <Screen testID="networking" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted>{t.nkLede}</P>
      <PageIntro k="networking" />
      <MembersLine />
      <Row style={{ marginVertical: 8 }}>
        <Chip label={t.nkTabOverview} active={tab === 'overview'} onPress={() => setTab('overview')} testID="nk-tab-overview" />
        <Chip label={t.nkTabWeekly} active={tab === 'weekly'} onPress={() => setTab('weekly')} testID="nk-tab-weekly" />
        <Chip label={t.nkTabFind} active={tab === 'find'} onPress={() => setTab('find')} testID="nk-tab-find" />
      </Row>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!(tab === 'overview' ? o : tab === 'weekly' ? w : f)} />
      {tab === 'find' ? <View testID="net-find">
        <P>{t.rlIntro}</P>
        <Row style={{ marginBottom: 8 }}>{KINDS.map(k => <Chip key={k} label={tx[`rlK_${k}`]!} active={kind === k} onPress={() => setKind(k)} testID={`rel-kind-${k}`} />)}</Row>
        {f ? <Card testID="rel-results">
          <H2>{tx[`rlK_${kind}`]!}</H2>
          <P muted style={{ fontSize: 13 }} testID="rel-rule">{tx[`rlRule_${kind}`]!}</P>
          {f.missing ? <>
            <P testID="rel-missing">{tx[`rlMiss_${kind}`] ?? f.missing}</P>
            <Button small kind="line" title={t.rlOpenProfile} onPress={() => router.push('/business/profile')} testID="rel-open-profile" />
          </> : f.matches.length ? <>
            <P muted style={{ fontSize: 13 }} testID="rel-count">{`${f.total === 1 ? t.rlCount1 : t.rlCountN.replace('{n}', String(f.total))}${(f.total ?? 0) > f.matches.length ? t.rlBest.replace('{n}', String(f.matches.length)) : ''}`}</P>
            {f.matches.map(m => <Card key={m.businessId} testID="rel-match">
              <P style={{ fontWeight: '700' }}>{m.name}</P>
              {m.industry || m.city ? <Eyebrow>{[m.industry, m.city].filter(Boolean).join(' · ')}</Eyebrow> : null}
              {m.reasons.map(r => <P key={r} muted style={{ fontSize: 13 }} testID="rel-reason">{relReason(t, r)}</P>)}
              <Row>
                <Button small kind="gold" title={t.rlAsk} onPress={() => ask(m.businessId, m.name)} testID="rel-ask" />
                <Button small kind="line" title={t.rlView} onPress={() => router.push(`/m/${m.slug}`)} testID="rel-view" />
              </Row>
            </Card>)}
          </> : <P muted testID="rel-none">{t.rlNone}</P>}
        </Card> : null}
      </View> : null}
      {tab === 'overview' && o ? <>
        <Card testID="net-waiting-you"><H2>{t.nkWaitingOnYou}</H2>{pending(o.introductions.waitingOnYou, true, t.nkNoneOnYou)}</Card>
        <Card testID="net-waiting-others"><H2>{t.nkWaitingOnOthers}</H2>{pending(o.introductions.waitingOnOthers, false, t.nkNoneOnOthers)}</Card>
        <Card testID="net-referrals">
          <H2>{t.nkReferrals}</H2>
          <P testID="net-ref-given">{t.nkGiven.replace('{n}', String(o.referrals.sentTotal)).replace('{o}', String(o.referrals.sentOpen)).replace('{w}', String(o.referrals.sentWon))}</P>
          <P testID="net-ref-received">{t.nkReceived.replace('{n}', String(o.referrals.receivedTotal)).replace('{o}', String(o.referrals.receivedOpen)).replace('{w}', String(o.referrals.receivedWon))}</P>
          <Button small kind="line" title={t.nkOpenReferrals} onPress={() => router.push('/business/referrals')} testID="net-open-referrals" />
        </Card>
        <Card testID="net-relationships">
          <H2>{t.nkRelationships}</H2>
          {o.relationships.length ? o.relationships.map(x => <Card key={x.businessId} testID="net-relationship" onPress={() => router.push(`/m/${x.slug}`)} label={x.name}>
            <P style={{ fontWeight: '700' }}>{x.name}</P>
            <P muted style={{ fontSize: 13 }}>{`${t.nkLastContact} ${when(x.lastContact)}`}</P>
            <P muted style={{ fontSize: 13 }} testID="net-relationship-tags">{[x.introductions > 0 ? t.nkIntroducedTag : '', x.meetings > 0 ? t.nkMeetings.replace('{n}', String(x.meetings)) : '',
              x.referralsSent > 0 ? t.nkRefGiven.replace('{n}', String(x.referralsSent)) : '', x.referralsReceived > 0 ? t.nkRefReceived.replace('{n}', String(x.referralsReceived)) : '',
              x.rooms > 0 ? t.nkRooms.replace('{n}', String(x.rooms)) : ''].filter(Boolean).join(' · ')}</P>
          </Card>) : <P muted testID="net-no-relationships">{t.nkNoRelationships}</P>}
        </Card>
        <Card testID="net-rooms">
          <H2>{t.nkRoomsTitle}</H2>
          {o.collaboration.rooms.length ? o.collaboration.rooms.map(x => <Card key={x.id} testID="net-room" onPress={() => router.push(`/business/room/${x.id}`)} label={x.name}>
            <P style={{ fontWeight: '700' }}>{x.name}</P>
            <P muted style={{ fontSize: 13 }}>{`${tx[`nkSt_${x.status}`] ?? x.status} · ${t.nkJoined} ${when(x.joinedAt)} · ${t.nkBusinesses.replace('{n}', String(x.businesses))}`}</P>
          </Card>) : <P muted>{t.nkNoRooms}</P>}
        </Card>
        <Card testID="net-meetings">
          <H2>{t.nkHeld}</H2>
          {o.collaboration.meetingsHeld.length ? o.collaboration.meetingsHeld.map(x => <P key={x.id} testID="net-meeting">{`${x.with} · ${when(x.at)}`}</P>) : <P muted>{t.nkNoHeld}</P>}
        </Card>
        <P muted style={{ fontSize: 12 }}>{t.nkNoteOverview}</P>
      </> : null}
      {tab === 'weekly' && w ? <>
        <P testID="net-week">{t.nkWeekOf.replace('{a}', longDay(w.weekStart)).replace('{b}', longDay(w.weekEnd))}</P>
        <Card testID="net-suggestions">
          <H2>{t.nkToMeet}</H2>
          {w.suggestions.length ? w.suggestions.map(s => <Card key={s.businessId} testID="net-suggestion">
            <P style={{ fontWeight: '700' }}>{s.name}</P>
            {s.industry || s.city ? <Eyebrow>{[s.industry, s.city].filter(Boolean).join(' · ')}</Eyebrow> : null}
            {s.reasons.map(r => <P key={r} muted style={{ fontSize: 13 }} testID="net-reason">{reasonText(t, r)}</P>)}
            <Row>
              <Button small kind="gold" title={t.nkAskIntro} onPress={() => ask(s.businessId, s.name)} testID="net-ask-intro" />
              <Button small kind="line" title={t.nkRefer} onPress={() => refer(s.businessId, s.name)} testID="net-refer" />
              <Button small kind="line" title={t.nkView} onPress={() => router.push(`/m/${s.slug}`)} testID="net-view" />
            </Row>
          </Card>) : <P muted testID="net-no-suggestions">{t.nkNoSuggestions}</P>}
        </Card>
        <Card testID="net-to-answer"><H2>{t.nkToAnswer}</H2>{pending(w.introductionsToAnswer, true, t.nkNoneOnYou)}</Card>
        <Card testID="net-followups">
          <H2>{t.nkFollowUps}</H2>
          {w.referralFollowUps.length ? w.referralFollowUps.map(f => <Card key={f.id} testID="net-followup" onPress={() => router.push('/business/referrals')} label={followText(t, f)}>
            <P style={{ fontWeight: '700' }}>{followText(t, f)}</P>
            <P muted style={{ fontSize: 13 }}>{`${f.number} · ${f.prospect} · ${f.stage.replace(/_/g, ' ')}${f.followUpDate ? ` · ${t.nkFollowBy.replace('{d}', longDay(f.followUpDate))}` : ''}`}</P>
          </Card>) : <P muted>{t.nkNoFollowUps}</P>}
        </Card>
        <Card testID="net-events">
          <H2>{t.nkEvents}</H2>
          {w.events.length ? w.events.map(e => <Card key={e.id} testID="net-event" onPress={() => router.push(`/events/${e.id}`)} label={e.title}>
            <P style={{ fontWeight: '700' }}>{e.title}</P>
            <P muted style={{ fontSize: 13 }}>{`${dateTime(e.startsAt, locale)}${e.place ? ` · ${e.place === 'Online' ? t.virtual : e.place}` : ''}`}</P>
          </Card>) : <P muted>{t.nkNoEvents}</P>}
        </Card>
        <Card testID="net-reconnect">
          <H2>{t.nkReconnect}</H2>
          {w.reconnect.length ? w.reconnect.map(x => <Card key={x.businessId} testID="net-reconnect-row">
            <P style={{ fontWeight: '700' }}>{x.name}</P>
            <P muted style={{ fontSize: 13 }}>{`${t.nkLastContact} ${when(x.lastContact)}`}</P>
            <Button small kind="line" title={t.nkMeet} onPress={() => meet(x.businessId, x.name)} testID="net-meet" />
          </Card>) : <P muted>{t.nkNoReconnect}</P>}
        </Card>
        <P muted style={{ fontSize: 12 }}>{t.nkNoteWeekly}</P>
      </> : null}
    </Screen>
  );
}

export default withMember(Networking, true);
