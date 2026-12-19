import React, { useCallback, useRef, useState } from 'react';
import { View, Linking } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, H2, Row, Chip, LoadState, Card, Button, Notice, Eyebrow, Field } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { errorText } from '../../../src/lib/errors';
import { dateTime, zonedIso, parseDollars, money } from '../../../src/lib/format';
import { useSession } from '../../../src/lib/session';
import { parseLink, routeFor } from '../../../src/lib/links';
import { color } from '../../../src/theme';
import { withMember } from '../../../src/components/membergate';

// One industry community, the same as the website's /portal/communities/<slug> (GET /v1/communities/:slug): its feed, open opportunities,
// events, the member directory with introductions and the referrals each business wants, sponsors, moderators and members. Moderators can
// remove a member; administrators name moderators and sponsors on the website. Website RR-98 and RR-99 add the forum, educational resources
// and government bids and grants with their official source and check time; members track them and moderators keep them current.
type Detail = {
  community: { id: string; slug: string; name: string; description: string | null; status: string; industries: { id: number; name: string }[]; members: number; joined: boolean; canModerate: boolean; canManage: boolean; room: string | null };
  moderators: { userId: string; name: string }[];
  people: { userId: string; name: string; moderator: boolean }[];
  feed: { id: string; body: string; publishedAt: string | null; business: string | null; link: string }[];
  directory: { businessId: string; name: string; slug: string; city: string | null; referralsWanted: string | null; availability: string | null }[];
  events: { id: string; title: string; startsAt: string; venue: string | null; organizer: string | null; link: string }[];
  opportunities: { kind: string; title: string; detail: string | null; business: string; createdAt: string; link: string }[];
  sponsors: { businessId: string; name: string; label: string; link: string }[];
  forum: { id: string; title: string; author: string; replies: number; locked: boolean; createdAt: string; activeAt: string }[];
  resources: { id: string; title: string; kind: string; url: string; description: string | null; source: string | null; reviewOn: string | null }[];
  bids: Opp[]; grants: Opp[];
};
type Opp = { id: string; title: string; issuer: string; level: string | null; number: string | null; sourceUrl: string; dueAt: string | null; estValueCents: number | null; summary: string | null; status: string; sourceCheckedAt: string; sourceCheckedBy: string | null };
const RES_KINDS = ['official_source', 'guide', 'checklist', 'template', 'video', 'tool', 'article'] as const;
const LEVELS = ['federal', 'state', 'county', 'city', 'school_district', 'transit', 'other'] as const;
class LocalProblem extends Error {}
const KIND: Record<string, string> = { Barter: 'cmKind_barter', Wanted: 'cmKind_wanted', 'Job opening': 'cmKind_job' };

// Website links from the API open the matching phone screen.
const open = (link: string) => { const tg = parseLink('https://thenetdfw.com' + link); if (tg) router.push(routeFor(tg) as never); };

function CommunityScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data, error, loading, reload } = useLoad(() => api<Detail>(`/v1/communities/${slug}`), [slug], 'community-' + slug);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const { business } = useSession();
  // Coming back from a topic (a reply, a lock, a removal) shows the forum as it is now.
  const seen = useRef(false);
  useFocusEffect(useCallback(() => { if (seen.current) reload(); seen.current = true; }, [reload]));
  const [topic, setTopic] = useState({ title: '', body: '' });
  const [res, setRes] = useState({ title: '', kind: 'official_source', url: '', source: '', description: '', reviewOn: '' });
  const [opp, setOpp] = useState({ kind: 'bid' as 'bid' | 'grant', title: '', issuer: '', level: 'federal', number: '', sourceUrl: '', d: '', h: '', est: '', summary: '' });
  const run = async (fn: () => Promise<unknown>, ok: string, after?: () => void) => {
    setMsg(null); setBusy(true);
    try { await fn(); setMsg({ tone: 'ok', text: ok }); after?.(); reload(); } catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); } finally { setBusy(false); }
  };
  if ((loading || error) && !data) return <Screen testID="community" edges={['bottom']}><LoadState loading={loading} error={error} onRetry={reload} hasData={false} /></Screen>;
  if (!data) return null;
  const c = data.community;
  const empty = (s: string, id: string) => <P muted style={{ fontSize: 13 }} testID={id}>{s}</P>;
  const line = { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.ivory200 };
  return (
    <Screen testID="community" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Stack.Screen options={{ title: c.name }} />
      <H1>{c.name}</H1>
      {c.description ? <P muted>{c.description}</P> : null}
      <P style={{ fontSize: 13 }} testID="cm-head">{`${t.cmIndustries}: ${c.industries.map(i => i.name).join(', ')} · ${c.members} ${c.members === 1 ? t.cmOneMember : t.cmMembers}${c.status === 'archived' ? ` · ${t.cmArchived}` : ''}`}</P>
      {msg ? <Notice tone={msg.tone} testID="cm-msg">{msg.text}</Notice> : null}
      <Row style={{ marginBottom: 8 }}>
        {c.status === 'active' ? <Button small kind={c.joined ? 'line' : 'gold'} busy={busy} title={c.joined ? t.cmLeaveCommunity : t.cmJoinCommunity}
          onPress={() => run(() => api(`/v1/communities/${c.id}/join`, { body: c.joined ? { leave: true } : {} }), c.joined ? t.cmLeft : t.cmJoined)} testID="cm-join" /> : null}
        {c.room ? <Button small kind="line" title={t.cmRoom} onPress={() => open(c.room!)} testID="cm-room" /> : null}
        <Button small kind="line" title={t.cmAll} onPress={() => router.push('/business/communities')} testID="cm-all" />
      </Row>
      {!c.room ? <P muted style={{ fontSize: 13 }} testID="cm-room-join">{t.cmRoomJoin}</P> : null}

      <H2>{t.cmFeed}</H2>
      <Card testID="cm-feed">{data.feed.length ? data.feed.map(p => <View key={p.id} style={line} testID="cm-post">
        <P muted style={{ fontSize: 12 }}>{`${p.business ?? t.cmMemberPost}${p.publishedAt ? ` · ${dateTime(p.publishedAt, locale)}` : ''}`}</P>
        <P>{p.body}</P>
        <P style={{ fontSize: 13, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => open(p.link)} testID="cm-post-open">{t.cmOpenPost}</P>
      </View>) : empty(t.cmNoFeed, 'cm-no-feed')}</Card>

      <H2>{t.cmOpps}</H2>
      <Card testID="cm-opps">{data.opportunities.length ? data.opportunities.map((o, i) => <View key={i} style={line} testID="cm-opp">
        <Eyebrow>{tx[KIND[o.kind] ?? ''] ?? o.kind}</Eyebrow>
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => open(o.link)}>{o.title}</P>
        <P muted style={{ fontSize: 13 }}>{`${o.business}${o.detail ? ` · ${o.detail}` : ''}`}</P>
      </View>) : empty(t.cmNoOpps, 'cm-no-opps')}</Card>

      <H2>{t.cmEvents}</H2>
      <Card testID="cm-events">{data.events.length ? data.events.map(e => <View key={e.id} style={line} testID="cm-event">
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => open(e.link)}>{e.title}</P>
        <P muted style={{ fontSize: 13 }}>{[dateTime(e.startsAt, locale), e.venue, e.organizer].filter(Boolean).join(' · ')}</P>
      </View>) : empty(t.cmNoEvents, 'cm-no-events')}</Card>

      <H2>{t.cmForum}</H2>
      <Card testID="cm-forum">{data.forum.length ? data.forum.map(d => <View key={d.id} style={line} testID="cm-topic">
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => router.push(`/business/discussion/${d.id}`)}>{`${d.title}${d.locked ? ` · ${t.cmLocked}` : ''}`}</P>
        <P muted style={{ fontSize: 13 }}>{`${d.author} · ${d.replies} ${d.replies === 1 ? t.cmOneReply : t.cmReplies} · ${dateTime(d.activeAt, locale)}`}</P>
      </View>) : empty(t.cmNoTopics, 'cm-no-topics')}
        {c.joined ? <View style={{ marginTop: 8 }} testID="cm-topic-form">
          <Field label={t.cmTopicTitle} value={topic.title} onChangeText={v => setTopic(x => ({ ...x, title: v }))} maxLength={160} testID="cm-topic-title" />
          <Field label={t.cmTopicBody} value={topic.body} onChangeText={v => setTopic(x => ({ ...x, body: v }))} multiline maxLength={8000} testID="cm-topic-body" />
          <Button small kind="line" busy={busy} disabled={topic.title.trim().length < 3 || topic.body.trim().length < 5} title={t.cmStartTopic}
            onPress={() => run(() => api(`/v1/communities/${c.id}/discussions`, { body: { title: topic.title.trim(), body: topic.body.trim() } }), t.cmTopicStarted, () => setTopic({ title: '', body: '' }))} testID="cm-topic-send" />
        </View> : <P muted style={{ fontSize: 13 }} testID="cm-topic-join">{t.cmJoinToPost}</P>}
      </Card>

      <H2>{t.cmResources}</H2>
      <Card testID="cm-resources">{data.resources.length ? data.resources.map(r => <View key={r.id} style={line} testID="cm-resource">
        <Eyebrow>{tx[`nwRes_${r.kind}`] ?? r.kind}</Eyebrow>
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => Linking.openURL(r.url)} testID="cm-resource-open">{r.title}</P>
        <P muted style={{ fontSize: 13 }}>{`${r.source ?? ''}${r.reviewOn ? ` · ${t.cmReviewBy} ${r.reviewOn}` : ''}`}</P>
        {r.description ? <P style={{ fontSize: 13 }}>{r.description}</P> : null}
        {c.canModerate ? <Button small kind="line" busy={busy} title={t.cmRemoveRes} onPress={() => run(() => api(`/v1/communities/${c.id}/resources/${r.id}/remove`, { body: {} }), t.cmResRemoved)} testID="cm-resource-remove" /> : null}
      </View>) : empty(t.cmNoResources, 'cm-no-resources')}
        {c.canModerate ? <View style={{ marginTop: 8 }} testID="cm-resource-form">
          <H2>{t.cmAddResource}</H2>
          <Field label={t.cmResTitle} value={res.title} onChangeText={v => setRes(x => ({ ...x, title: v }))} testID="cm-res-title" />
          <Row style={{ marginBottom: 8 }}>{RES_KINDS.map(k => <Chip key={k} label={tx[`nwRes_${k}`]!} active={res.kind === k} onPress={() => setRes(x => ({ ...x, kind: k }))} testID={`cm-res-kind-${k}`} />)}</Row>
          <Field label={t.cmResUrl} value={res.url} onChangeText={v => setRes(x => ({ ...x, url: v }))} autoCapitalize="none" testID="cm-res-url" />
          <Field label={t.cmResSource} value={res.source} onChangeText={v => setRes(x => ({ ...x, source: v }))} testID="cm-res-source" />
          <Field label={t.cmResDesc} value={res.description} onChangeText={v => setRes(x => ({ ...x, description: v }))} multiline testID="cm-res-desc" />
          <Field label={t.cmResReview} value={res.reviewOn} onChangeText={v => setRes(x => ({ ...x, reviewOn: v }))} placeholder="2027-06-30" testID="cm-res-review" />
          <Button small kind="line" busy={busy} title={t.cmAddResourceBtn} testID="cm-res-send" onPress={() => run(async () => {
            if (!/^https:\/\//.test(res.url.trim())) throw new LocalProblem(t.cmHttps);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(res.reviewOn.trim())) throw new LocalProblem(t.cmDateNeeded);
            await api(`/v1/communities/${c.id}/resources`, { body: { title: res.title.trim(), kind: res.kind, url: res.url.trim(), source: res.source.trim(), reviewOn: res.reviewOn.trim(), ...(res.description.trim() ? { description: res.description.trim() } : {}) } });
          }, t.cmResAdded, () => setRes({ title: '', kind: 'official_source', url: '', source: '', description: '', reviewOn: '' }))} />
        </View> : null}
      </Card>

      <H2>{t.cmGov}</H2>
      <P muted style={{ fontSize: 13 }}>{t.cmGovNote}</P>
      <Card testID="cm-gov">
        {([['bid', t.cmBids, data.bids, t.cmNoBids], ['grant', t.cmGrants, data.grants, t.cmNoGrants]] as const).map(([kind, h, list, none]) => <View key={kind} testID={`cm-gov-${kind}s`}>
          <Eyebrow>{h}</Eyebrow>
          {list.length ? list.map(o => <View key={o.id} style={line} testID={`cm-${kind}`}>
            <P style={{ fontWeight: '700' }}>{`${o.title}${o.status !== 'open' ? ` · ${o.status === 'closed' ? t.cmClosed : t.cmWithdrawn}` : ''}`}</P>
            <P muted style={{ fontSize: 13 }}>{[o.issuer, o.number, o.dueAt ? `${t.cmDue} ${dateTime(o.dueAt, locale)}` : null, o.estValueCents != null ? `${t.cmEstimated} ${money(o.estValueCents, locale)}` : null].filter(Boolean).join(' · ')}</P>
            {o.summary ? <P style={{ fontSize: 13 }}>{o.summary}</P> : null}
            <P style={{ fontSize: 13, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => Linking.openURL(o.sourceUrl)} testID="cm-opp-source">{t.cmOfficial}</P>
            <P muted style={{ fontSize: 13 }} testID="cm-checked">{`${t.cmChecked} ${dateTime(o.sourceCheckedAt, locale)}${o.sourceCheckedBy ? ` ${t.cmBy} ${o.sourceCheckedBy}` : ''}`}</P>
            <Row style={{ marginTop: 4 }}>
              {c.joined && business && o.status === 'open' ? <Button small kind="line" busy={busy} title={kind === 'bid' ? t.cmTrackBid : t.cmSaveGrant} testID="cm-track" onPress={() => run(async () => {
                await api(`/v1/communities/${c.id}/opportunities/${o.id}/track`, { body: { businessId: business.id } });
              }, kind === 'bid' ? t.cmTracked : t.cmGrantSaved, () => router.push(kind === 'bid' ? '/business/bids' : '/business/grant-leads'))} /> : null}
              {c.canModerate ? <Button small kind="line" busy={busy} title={t.cmCheckedToday} testID="cm-checked-today" onPress={() => run(() => api(`/v1/communities/${c.id}/opportunities/${o.id}`, { body: { sourceChecked: true } }), t.cmSaved)} /> : null}
              {c.canModerate && o.status === 'open' ? <Button small kind="line" busy={busy} title={t.cmMarkClosed} testID="cm-mark-closed" onPress={() => run(() => api(`/v1/communities/${c.id}/opportunities/${o.id}`, { body: { status: 'closed' } }), t.cmSaved)} /> : null}
            </Row>
          </View>) : empty(none, `cm-no-${kind}s`)}
        </View>)}
        {c.canModerate ? <View style={{ marginTop: 8 }} testID="cm-opp-form">
          <H2>{t.cmPostOpp}</H2>
          <Row style={{ marginBottom: 8 }}>
            <Chip label={t.cmOppBid} active={opp.kind === 'bid'} onPress={() => setOpp(x => ({ ...x, kind: 'bid' }))} testID="cm-opp-kind-bid" />
            <Chip label={t.cmOppGrant} active={opp.kind === 'grant'} onPress={() => setOpp(x => ({ ...x, kind: 'grant' }))} testID="cm-opp-kind-grant" />
          </Row>
          <Field label={t.cmOppTitle} value={opp.title} onChangeText={v => setOpp(x => ({ ...x, title: v }))} testID="cm-opp-title" />
          <Field label={t.cmIssuer} value={opp.issuer} onChangeText={v => setOpp(x => ({ ...x, issuer: v }))} testID="cm-opp-issuer" />
          {opp.kind === 'bid' ? <Row style={{ marginBottom: 8 }}>{LEVELS.map(k => <Chip key={k} label={tx[`bdLvl_${k}`]!} active={opp.level === k} onPress={() => setOpp(x => ({ ...x, level: k }))} testID={`cm-opp-level-${k}`} />)}</Row> : null}
          <Field label={t.cmNumber} value={opp.number} onChangeText={v => setOpp(x => ({ ...x, number: v }))} testID="cm-opp-number" />
          <Field label={t.cmSourceUrl} value={opp.sourceUrl} onChangeText={v => setOpp(x => ({ ...x, sourceUrl: v }))} autoCapitalize="none" testID="cm-opp-url" />
          <Field label={t.cmDueDate} value={opp.d} onChangeText={v => setOpp(x => ({ ...x, d: v }))} placeholder="2027-02-15" testID="cm-opp-date" />
          <Field label={t.cmDueTime} value={opp.h} onChangeText={v => setOpp(x => ({ ...x, h: v }))} placeholder="14:00" testID="cm-opp-time" />
          <Field label={t.cmEst} value={opp.est} onChangeText={v => setOpp(x => ({ ...x, est: v }))} keyboardType="decimal-pad" testID="cm-opp-est" />
          <Field label={t.cmSummary} value={opp.summary} onChangeText={v => setOpp(x => ({ ...x, summary: v }))} multiline testID="cm-opp-summary" />
          <P muted style={{ fontSize: 13 }}>{t.cmPostNote}</P>
          <Button small kind="line" busy={busy} title={t.cmPostOppBtn} testID="cm-opp-send" onPress={() => run(async () => {
            if (!/^https:\/\//.test(opp.sourceUrl.trim())) throw new LocalProblem(t.cmHttps);
            const due = opp.d.trim() || opp.h.trim() ? zonedIso(opp.d, opp.h || '17:00') : null;
            if ((opp.d.trim() || opp.h.trim()) && !due) throw new LocalProblem(t.cmDateNeeded);
            const est = opp.est.trim() ? parseDollars(opp.est) : null;
            if (opp.est.trim() && est == null) throw new LocalProblem(t.cmEstNeeded);
            await api(`/v1/communities/${c.id}/opportunities`, { body: { kind: opp.kind, title: opp.title.trim(), issuer: opp.issuer.trim(), sourceUrl: opp.sourceUrl.trim(),
              ...(opp.kind === 'bid' ? { level: opp.level } : {}), ...(opp.number.trim() ? { number: opp.number.trim() } : {}), ...(due ? { dueAt: due } : {}),
              ...(est != null ? { estValueCents: est } : {}), ...(opp.summary.trim() ? { summary: opp.summary.trim() } : {}) } });
          }, t.cmOppPosted, () => setOpp({ kind: 'bid', title: '', issuer: '', level: 'federal', number: '', sourceUrl: '', d: '', h: '', est: '', summary: '' }))} />
        </View> : null}
      </Card>

      <H2>{t.cmDirectory}</H2>
      <P muted style={{ fontSize: 13 }}>{t.cmDirectoryNote}</P>
      <Card testID="cm-directory">{data.directory.length ? data.directory.map(b => <View key={b.businessId} style={line} testID="cm-business">
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => router.push(`/m/${b.slug}`)}>{b.name}</P>
        {b.city ? <P muted style={{ fontSize: 13 }}>{b.city}</P> : null}
        <P style={{ fontSize: 13 }}>{`${t.cmWants}: ${b.referralsWanted || t.cmNotGiven} · ${t.cmAvailability}: ${b.availability ? tx[`avail_${b.availability}`] ?? b.availability : t.cmNotGiven}`}</P>
        <Row style={{ marginTop: 4 }}>
          <Button small kind="line" title={t.cmAskIntro} onPress={() => router.push({ pathname: '/business/introductions', params: { to: b.businessId, toName: b.name } })} testID="cm-intro" />
          <Button small kind="line" title={t.cmSendReferral} onPress={() => router.push({ pathname: '/business/referrals', params: { to: b.businessId, toName: b.name } })} testID="cm-referral" />
        </Row>
      </View>) : empty(t.cmNoDirectory, 'cm-no-directory')}</Card>

      <H2>{t.cmSponsors}</H2>
      <Card testID="cm-sponsors">{data.sponsors.length ? data.sponsors.map(s => <View key={s.businessId} style={line} testID="cm-sponsor">
        <P style={{ fontWeight: '700', textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => open(s.link)}>{s.name}</P>
        <P muted style={{ fontSize: 13 }}>{s.label}</P>
      </View>) : empty(t.cmNoSponsors, 'cm-no-sponsors')}</Card>

      <H2>{t.cmModerators}</H2>
      <Card testID="cm-moderators">{data.moderators.length ? data.moderators.map(m => <P key={m.userId} testID="cm-moderator">{m.name}</P>) : empty(t.cmNoModerators, 'cm-no-moderators')}</Card>

      <H2>{t.cmPeople}</H2>
      <Card testID="cm-people">{data.people.length ? data.people.map(p => <View key={p.userId} style={line} testID="cm-person">
        <P>{`${p.name}${p.moderator ? ` (${t.cmModerator})` : ''}`}</P>
        {c.canModerate && !p.moderator ? <Button small kind="danger" busy={busy} title={t.cmRemove} onPress={() => run(() => api(`/v1/communities/${c.id}/members/${p.userId}/remove`, { body: {} }), t.cmRemoved)} testID="cm-remove" /> : null}
      </View>) : empty(t.cmNoPeople, 'cm-no-people')}</Card>
      {c.canManage ? <P muted style={{ fontSize: 13 }} testID="cm-manage-web">{t.cmManageWeb}</P> : null}
    </Screen>
  );
}

export default withMember(CommunityScreen, false);
