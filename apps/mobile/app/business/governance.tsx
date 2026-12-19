import React, { useMemo, useState } from 'react';
import { Linking } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api, ApiError } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { dateTime } from '../../src/lib/format';
import { useSession } from '../../src/lib/session';
import { CredentialsTab, PolicyTab, GroupBuyTab, AdsTab } from '../../src/components/govmore';
import { withMember } from '../../src/components/membergate';

type Tally = { yes: number; no: number; abstain: number; recused: number; participated: number };
type Motion = { id: string; text: string; method: 'secret' | 'roll_call'; majority: 'simple' | 'two_thirds'; quorum: number; eligible: number; canVote: boolean; status: string; result: string | null;
  certifiedAt: string | null; myStatus: string | null; tally: Tally | null; roll: { display_name: string; choice: string }[] | null };
type Board = { seats: { userId: string; name: string; title: string; termStart: string | null; termEnd: string | null; active: boolean }[];
  meetings: { id: string; title: string; meetsAt: string; location: string | null; agenda: string; packetUrls: string[] | null; minutes: string | null; minutesApprovedAt: string | null }[]; motions: Motion[] };
type Committee = { id: string; name: string; charter: string; status: string; members: { userId: string; name: string; role: string }[]; mine: boolean };
type Rec = { id: string; kind: string; title: string; body: string; meetsOn: string | null; author: string };
type Award = { id: string; category: string; title: string; criteria: string; period: string; status: string; nominationsClose: string | null; honoree: string | null; needsMyConsent: boolean; conflicted: boolean };
type Person = { userId: string; name: string; business: string };
export type GovTab = 'board' | 'committees' | 'recognition' | 'credentials' | 'policy' | 'groupbuy' | 'ads';
const TABS: GovTab[] = ['board', 'committees', 'recognition', 'credentials', 'policy', 'groupbuy', 'ads'];
const KINDS = ['agenda', 'minutes', 'report', 'decision'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Msg = { tone: 'ok' | 'error'; text: string } | null;

function BoardTab({ setMsg }: { setMsg: (m: Msg) => void }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  // Opening, closing and certifying are for administrators who manage the board; the API checks the permission.
  const manager = (useSession().me?.adminRoles?.length ?? 0) > 0;
  const { data, error, loading, reload } = useLoad(() => api<Board>('/v1/governance/board').catch(e => { if (e instanceof ApiError && e.status === 403) return null; throw e; }), [], 'gov-board');
  const act = (path: string, body: object = {}) => async () => {
    setMsg(null);
    try { await api(path, { body }); setMsg({ tone: 'ok', text: t.gvDone }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  if (loading || error) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  if (!data) return <Card testID="board-only"><P style={{ fontWeight: '700' }}>{t.gvBoardOnly}</P><P muted>{t.gvBoardOnlyNote}</P></Card>;
  return (
    <>
      <H2>{t.gvDirectors}</H2>
      {data.seats.length ? data.seats.map(s => <P key={s.userId} testID="board-seat">{`${s.name} · ${s.title}${s.termStart ? ` · ${s.termStart}` : ''}${s.termEnd ? ` ${t.gvTo} ${s.termEnd}` : ''}${s.active ? '' : ` · ${t.gvFormer}`}`}</P>) : <P muted>{t.gvNoDirectors}</P>}
      <H2>{t.gvMotions}</H2>
      {data.motions.length ? data.motions.map(m => <Card key={m.id} testID="motion">
        <Eyebrow>{[tx[`gvStatus_${m.status}`] ?? m.status, m.result ? tx[`gvResult_${m.result}`] ?? m.result : '', m.certifiedAt ? t.gvCertified : ''].filter(Boolean).join(' · ')}</Eyebrow>
        <P style={{ fontWeight: '700' }}>{m.text}</P>
        <P muted style={{ fontSize: 13 }}>{`${m.method === 'secret' ? t.gvSecret : t.gvRollCall} · ${m.majority === 'two_thirds' ? t.gvTwoThirds : t.gvSimple} · ${t.gvQuorum} ${m.quorum} ${t.gvOf} ${m.eligible}`}</P>
        {m.tally ? <P style={{ fontSize: 13 }} testID="motion-tally">{`${t.gvYes} ${m.tally.yes} · ${t.gvNo} ${m.tally.no} · ${t.gvAbstain} ${m.tally.abstain} · ${t.gvRecused} ${m.tally.recused} · ${t.gvVoted} ${m.tally.participated}`}</P> : null}
        {m.roll ? <P muted style={{ fontSize: 13 }} testID="motion-roll">{m.roll.map(v => `${v.display_name}: ${tx[`gvChoice_${v.choice}`] ?? v.choice}`).join(' · ')}</P> : null}
        {m.myStatus ? <P testID="motion-mine" style={{ fontSize: 13 }}>{m.myStatus === 'recused' ? t.gvYouRecused : t.gvYouVoted}</P> : null}
        <Row>
          {m.status === 'open' && m.canVote && !m.myStatus ? (['yes', 'no', 'abstain', 'recuse'] as const).map(c => <Button key={c} small kind={c === 'yes' ? 'gold' : 'line'} title={tx[`gvChoice_${c}`]!} onPress={act(`/v1/governance/board/motions/${m.id}/vote`, { choice: c })} testID={`motion-vote-${c}`} />) : null}
          {manager && m.status === 'draft' ? <Button small kind="line" title={t.gvOpenVoting} onPress={act(`/v1/governance/board/motions/${m.id}/open`)} testID="motion-open" /> : null}
          {manager && m.status === 'open' ? <Button small kind="line" title={t.gvCloseVoting} onPress={act(`/v1/governance/board/motions/${m.id}/close`)} testID="motion-close" /> : null}
          {manager && m.status === 'closed' && !m.certifiedAt ? <Button small kind="line" title={t.gvCertify} onPress={act(`/v1/governance/board/motions/${m.id}/certify`)} testID="motion-certify" /> : null}
        </Row>
      </Card>) : <P muted>{t.gvNoMotions}</P>}
      <P muted style={{ fontSize: 13 }}>{t.gvSecretNote}</P>
      <H2>{t.gvMeetings}</H2>
      {data.meetings.length ? data.meetings.map(m => <Card key={m.id} testID="board-meeting">
        <Eyebrow>{`${dateTime(m.meetsAt, locale)}${m.minutesApprovedAt ? ` · ${t.gvMinutesApproved}` : ''}`}</Eyebrow>
        <P style={{ fontWeight: '700' }}>{m.title}</P>
        {m.location ? <P muted style={{ fontSize: 13 }}>{m.location}</P> : null}
        <P style={{ fontSize: 14 }}>{m.agenda}</P>
        {(m.packetUrls ?? []).filter(u => u.startsWith('https://')).map(u => <P key={u} style={{ fontSize: 13 }} accessibilityRole="link" onPress={() => Linking.openURL(u)}>{u}</P>)}
        {m.minutes ? <><P muted style={{ fontSize: 13 }}>{t.gvMinutes}</P><P style={{ fontSize: 14 }}>{m.minutes}</P></> : null}
      </Card>) : <P muted>{t.gvNoMeetings}</P>}
    </>
  );
}

function CommitteesTab({ setMsg }: { setMsg: (m: Msg) => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [open, setOpen] = useState<string | null>(null);
  const list = useLoad(() => api<{ committees: Committee[] }>('/v1/governance/committees').then(r => r.committees), [], 'gov-committees');
  const recs = useLoad(() => open ? api<{ records: Rec[] }>(`/v1/governance/committees/${open}/records`).then(r => r.records) : Promise.resolve(null), [open]);
  const [f, setF] = useState({ kind: 'minutes' as string, title: '', body: '', meetsOn: '' });
  const [busy, setBusy] = useState(false);
  const c = list.data?.find(x => x.id === open);
  const add = async () => {
    if (f.meetsOn && !DATE.test(f.meetsOn)) { setMsg({ tone: 'error', text: t.pfDateFormat }); return; }
    setBusy(true); setMsg(null);
    try { await api(`/v1/governance/committees/${open}/records`, { body: { kind: f.kind, title: f.title.trim(), body: f.body.trim(), ...(f.meetsOn ? { meetsOn: f.meetsOn } : {}) } }); setF({ kind: 'minutes', title: '', body: '', meetsOn: '' }); setMsg({ tone: 'ok', text: t.gvDone }); recs.reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(false); }
  };
  if (c) return (
    <>
      <Button small kind="line" title={t.gvAllCommittees} onPress={() => setOpen(null)} testID="committee-back" />
      <H2>{c.name}</H2>
      <P style={{ fontSize: 14 }}>{c.charter}</P>
      <LoadState loading={recs.loading} error={recs.error} onRetry={recs.reload} hasData={!!recs.data} />
      {recs.data ? (recs.data.length ? recs.data.map(r => <Card key={r.id} testID="committee-record">
        <Eyebrow>{`${tx[`gvKind_${r.kind}`] ?? r.kind} · ${r.author}${r.meetsOn ? ` · ${String(r.meetsOn).slice(0, 10)}` : ''}`}</Eyebrow>
        <P style={{ fontWeight: '700' }}>{r.title}</P><P style={{ fontSize: 14 }}>{r.body}</P>
      </Card>) : <P muted testID="committee-no-records">{t.gvNoRecords}</P>) : null}
      {c.mine ? <Card testID="committee-record-form">
        <P style={{ fontWeight: '700' }}>{t.gvAddRecord}</P>
        <Row style={{ marginBottom: 8 }}>{KINDS.map(k => <Chip key={k} label={tx[`gvKind_${k}`]!} active={f.kind === k} onPress={() => setF({ ...f, kind: k })} testID={`record-kind-${k}`} />)}</Row>
        <Field label={t.gvMeetingDate} value={f.meetsOn} onChangeText={v => setF({ ...f, meetsOn: v })} maxLength={10} autoCapitalize="none" testID="record-date" />
        <Field label={t.gvRecTitle} value={f.title} onChangeText={v => setF({ ...f, title: v })} maxLength={160} testID="record-title" />
        <Field label={t.gvText} value={f.body} onChangeText={v => setF({ ...f, body: v })} multiline maxLength={20000} testID="record-body" />
        <Button title={t.gvSaveRecord} busy={busy} disabled={f.title.trim().length < 3 || f.body.trim().length < 3} onPress={add} testID="record-save" />
      </Card> : null}
    </>
  );
  return (
    <>
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.data} />
      {list.data ? (list.data.length ? list.data.map(x => <Card key={x.id} testID="committee">
        {x.mine ? <Eyebrow>{t.gvYouServe}</Eyebrow> : null}
        <P style={{ fontWeight: '700' }}>{x.name}</P>
        <P style={{ fontSize: 14 }}>{x.charter}</P>
        <P muted style={{ fontSize: 13 }}>{x.members.map(m => `${m.name}${m.role === 'chair' ? ` (${t.gvChair})` : ''}`).join(' · ') || t.gvNoMembers}</P>
        <Button small kind="line" title={t.gvRecords} onPress={() => setOpen(x.id)} testID="committee-open" />
      </Card>) : <P muted>{t.gvNoCommittees}</P>) : null}
    </>
  );
}

function RecognitionTab({ setMsg }: { setMsg: (m: Msg) => void }) {
  const { t } = useI18n();
  const { data, error, loading, reload } = useLoad(() => api<{ awards: Award[] }>('/v1/governance/awards').then(r => r.awards), [], 'gov-awards');
  const people = useLoad(() => api<{ members: Person[] }>('/v1/classroom/members').then(r => { const seen = new Set<string>(); return r.members.filter(m => !seen.has(m.userId) && !!seen.add(m.userId)); }), []);
  const [nom, setNom] = useState<Record<string, { find: string; who: Person | null; reason: string }>>({});
  const [conf, setConf] = useState<Record<string, string>>({});
  const act = (path: string, body: object, after?: () => void) => async () => {
    setMsg(null);
    try { await api(path, { body }); after?.(); setMsg({ tone: 'ok', text: t.gvDone }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  if (loading || error) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  return (
    <>
      {data?.length ? data.map(a => {
        const n = nom[a.id] ?? { find: '', who: null, reason: '' };
        const setN = (v: Partial<typeof n>) => setNom(s => ({ ...s, [a.id]: { ...n, ...v } }));
        const hits = n.find.trim().length >= 2 && !n.who ? (people.data ?? []).filter(p => `${p.name} ${p.business}`.toLowerCase().includes(n.find.trim().toLowerCase())).slice(0, 6) : [];
        return <Card key={a.id} testID="award">
          <Eyebrow>{`${a.category} · ${a.period}`}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{a.title}</P>
          <P muted style={{ fontSize: 13 }}>{`${(t as unknown as Record<string, string>)[`gvAward_${a.status}`] ?? a.status}${a.nominationsClose ? ` · ${t.gvNominationsClose} ${a.nominationsClose}` : ''}`}</P>
          <P style={{ fontSize: 14 }}>{a.criteria}</P>
          {a.honoree ? <P style={{ fontWeight: '700' }} testID="award-honoree">{`${t.gvHonoree}: ${a.honoree}`}</P> : null}
          {a.needsMyConsent ? <Row>
            <Button small title={t.gvAnnounce} onPress={act(`/v1/governance/awards/${a.id}/consent`, { public: true })} testID="award-public" />
            <Button small kind="line" title={t.gvKeepPrivate} onPress={act(`/v1/governance/awards/${a.id}/consent`, { public: false })} testID="award-private" />
          </Row> : null}
          {a.status === 'nominations' ? <Card testID="award-nominate">
            <P style={{ fontWeight: '700' }}>{t.gvNominate}</P>
            {n.who ? <Row style={{ alignItems: 'center' }}><P testID="nominee-chosen" style={{ flex: 1 }}>{`${n.who.name}, ${n.who.business}`}</P><Button small kind="line" title={t.gvChange} onPress={() => setN({ who: null })} testID="nominee-change" /></Row>
              : <Field label={t.gvFindMember} value={n.find} onChangeText={v => setN({ find: v })} maxLength={80} testID="nominee-find" />}
            {hits.map(p => <Button key={p.userId} small kind="line" title={`${p.name}, ${p.business}`} onPress={() => setN({ who: p, find: '' })} testID="nominee-pick" />)}
            <Field label={t.gvWhy} value={n.reason} onChangeText={v => setN({ reason: v })} multiline maxLength={2000} testID="nominee-reason" />
            <Button small kind="line" title={t.gvNominateBtn} disabled={!n.who || n.reason.trim().length < 20} onPress={act(`/v1/governance/awards/${a.id}/nominate`, { nomineeUserId: n.who?.userId, reason: n.reason.trim() }, () => setNom(s => ({ ...s, [a.id]: { find: '', who: null, reason: '' } })))} testID="nominee-send" />
            <P muted style={{ fontSize: 12 }}>{t.gvNominateNote}</P>
          </Card> : null}
          {a.conflicted ? <P testID="award-conflicted" style={{ fontSize: 13 }}>{t.gvConflictDeclared}</P> : <>
            <Field label={t.gvConflictNote} value={conf[a.id] ?? ''} onChangeText={v => setConf(s => ({ ...s, [a.id]: v }))} maxLength={500} testID="award-conflict-note" />
            <Button small kind="line" title={t.gvDeclareConflict} onPress={act(`/v1/governance/awards/${a.id}/conflict`, (conf[a.id] ?? '').trim() ? { note: conf[a.id]!.trim() } : {})} testID="award-conflict" />
          </>}
        </Card>;
      }) : <P muted>{t.gvNoAwards}</P>}
    </>
  );
}

// Governance, the same records as the website's /portal/governance (/v1/governance): the board portal for directors, committees, recognition awards,
// credentials, government affairs, group buying and sponsored placements.
function Governance() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const p = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<GovTab>(TABS.includes(p.tab as GovTab) ? p.tab as GovTab : 'board');
  const [msg, setMsg] = useState<Msg>(null);
  const body = useMemo(() => tab === 'board' ? <BoardTab setMsg={setMsg} /> : tab === 'committees' ? <CommitteesTab setMsg={setMsg} /> : tab === 'recognition' ? <RecognitionTab setMsg={setMsg} />
    : tab === 'credentials' ? <CredentialsTab setMsg={setMsg} /> : tab === 'policy' ? <PolicyTab setMsg={setMsg} /> : tab === 'groupbuy' ? <GroupBuyTab setMsg={setMsg} /> : <AdsTab setMsg={setMsg} />, [tab]);
  return (
    <Screen testID="governance" edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.gvNote}</P>
      <Row style={{ marginBottom: 12 }}>{TABS.map(k => <Chip key={k} label={tx[`gvTab_${k}`]!} active={tab === k} onPress={() => { setTab(k); setMsg(null); }} testID={`gov-tab-${k}`} />)}</Row>
      {msg ? <Notice tone={msg.tone} testID="gov-msg">{msg.text}</Notice> : null}
      {body}
    </Screen>
  );
}

export default withMember(Governance, false);
