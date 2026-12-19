import React, { useState } from 'react';
import { Linking } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime, day, money, parseDollars, zonedIso } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Bid = { id: string; title: string; agency: string; level: string; solicitationNo: string | null; sourceUrl: string | null; naics: string | null; setAside: string | null; dueAt: string | null;
  questionsDueAt: string | null; estValueCents: number | null; status: string; awardValueCents: number | null; notes: string | null; checklist: { label: string; done: boolean }[] };
type Tab = 'open' | 'closed' | 'add' | 'sources';
const LEVELS = ['federal', 'state', 'county', 'city', 'school_district', 'transit', 'other'] as const;
const SET = ['none', 'small_business', '8a', 'hubzone', 'wosb', 'edwosb', 'sdvosb', 'vosb', 'hub_texas', 'mbe', 'wbe', 'dbe', 'other'] as const;
const STATUS = ['watching', 'preparing', 'submitted', 'awarded', 'not_awarded', 'no_bid', 'canceled'] as const;
const SOURCES: [string, string][] = [['https://sam.gov/search/?index=opp', 'sam'], ['https://www.comptroller.texas.gov/purchasing/vendor/information.php', 'tx'],
  ['https://dallascityhall.com/departments/procurement', 'dallas'], ['https://fortworthtexas.gov/departments/finance/purchasing/bids-current', 'fw'],
  ['https://www.dallascounty.org/departments/purchasing/currentbids.php', 'dc'], ['https://www.tarrantcounty.com/en/purchasing/how-to-do-business.html', 'tc']];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const OPEN = ['watching', 'preparing'];
const blank = { title: '', agency: '', level: 'federal' as string, solicitationNo: '', naics: '', setAside: 'none' as string, dueD: '', dueT: '', qD: '', qT: '', sourceUrl: '', est: '', notes: '' };

// Government bids, private to the member's business, the same records as the website's /portal/bids (/v1/ecosystem/bids).
function Bids() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const tx = t as unknown as Record<string, string>;
  const p = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(['open', 'closed', 'add', 'sources'].includes(p.tab ?? '') ? p.tab as Tab : 'open');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [f, setF] = useState(blank);
  const [edit, setEdit] = useState<Record<string, { status: string; done: string[]; award: string }>>({});
  const biz = business?.id;
  const { data, error, loading, offline, reload } = useLoad(() => api<{ bids: Bid[]; checklistItems: string[] }>(`/v1/ecosystem/bids?businessId=${biz}`), [biz], `bids-${biz}`);
  if (!biz) return <Screen testID="bids" edges={['bottom']}><Notice>{t.noBusiness}</Notice></Screen>;
  const bids = data?.bids ?? [];
  const open = bids.filter(b => OPEN.includes(b.status));
  const won = bids.filter(b => b.status === 'awarded');
  const shown = tab === 'open' ? open : bids.filter(b => !OPEN.includes(b.status));
  const chk = (label: string) => { const i = data?.checklistItems.indexOf(label) ?? -1; return (i >= 0 ? tx[`bdChk_${i}`] : undefined) ?? label; };
  const due = f.dueD || f.dueT ? zonedIso(f.dueD, f.dueT || '17:00') : null;
  const qdue = f.qD || f.qT ? zonedIso(f.qD, f.qT || '17:00') : null;
  const bad = f.title.trim().length < 3 || f.agency.trim().length < 2 || (!!f.naics.trim() && !/^[0-9]{2,6}$/.test(f.naics.trim())) || ((f.dueD || f.dueT) && !(DATE.test(f.dueD) && due)) || ((f.qD || f.qT) && !(DATE.test(f.qD) && qdue))
    || (!!f.sourceUrl.trim() && !f.sourceUrl.trim().startsWith('https://')) || (!!f.est.trim() && parseDollars(f.est) == null);
  const save = async () => {
    setMsg(null);
    try {
      await api('/v1/ecosystem/bids', { body: { businessId: biz, title: f.title.trim(), agency: f.agency.trim(), level: f.level, ...(f.setAside !== 'none' ? { setAside: f.setAside } : {}),
        ...(f.solicitationNo.trim() ? { solicitationNo: f.solicitationNo.trim() } : {}), ...(f.naics.trim() ? { naics: f.naics.trim() } : {}), ...(due ? { dueAt: due } : {}), ...(qdue ? { questionsDueAt: qdue } : {}),
        ...(f.sourceUrl.trim() ? { sourceUrl: f.sourceUrl.trim() } : {}), ...(f.est.trim() ? { estValueCents: parseDollars(f.est)! } : {}), ...(f.notes.trim() ? { notes: f.notes.trim() } : {}) } });
      setF(blank); setTab('open'); setMsg({ tone: 'ok', text: t.bdSaved }); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const ed = (b: Bid) => edit[b.id] ?? { status: b.status, done: b.checklist.filter(c => c.done).map(c => c.label), award: '' };
  const update = (b: Bid) => async () => {
    setMsg(null); const e = ed(b);
    try {
      await api(`/v1/ecosystem/bids/${b.id}`, { body: { status: e.status, done: e.done, ...(e.award.trim() ? { awardValueCents: parseDollars(e.award) ?? 0 } : {}) } });
      setEdit(x => { const y = { ...x }; delete y[b.id]; return y; }); setMsg({ tone: 'ok', text: t.bdSaved }); reload();
    } catch (err) { setMsg({ tone: 'error', text: errorText(err, t) }); }
  };
  return (
    <Screen testID="bids" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.bdNote}</P>
      {data ? <Card testID="bids-stats">
        <P testID="bids-stat-open">{`${t.bdOpenN}: ${open.length}`}</P>
        <P testID="bids-stat-due">{`${t.bdDue14}: ${open.filter(b => b.dueAt && new Date(b.dueAt).getTime() - Date.now() < 14 * 864e5).length}`}</P>
        <P testID="bids-stat-won">{`${t.bdAwardedN}: ${won.length}`}</P>
        <P testID="bids-stat-value">{`${t.bdAwardedValue}: ${won.length ? money(won.reduce((s, b) => s + (b.awardValueCents ?? 0), 0), locale) : '—'}`}</P>
      </Card> : null}
      <Row style={{ marginBottom: 8 }}>
        {([['open', t.bdTabOpen], ['closed', t.bdTabClosed], ['add', t.bdTabAdd], ['sources', t.bdTabSources]] as [Tab, string][]).map(([k, l]) => <Chip key={k} label={l} active={tab === k} onPress={() => { setMsg(null); setTab(k); }} testID={`bids-tab-${k}`} />)}
      </Row>
      {msg ? <Notice tone={msg.tone} testID="bids-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />

      {(tab === 'open' || tab === 'closed') && data ? (shown.length ? shown.map(b => { const e = ed(b); return <Card key={b.id} testID="bid-row">
        <Eyebrow>{tx[`bdSt_${b.status}`] ?? b.status}</Eyebrow>
        <P style={{ fontWeight: '700' }}>{b.title}</P>
        <P muted style={{ fontSize: 13 }} testID="bid-meta">{[b.agency, tx[`bdLvl_${b.level}`] ?? b.level, b.solicitationNo, b.naics ? `NAICS ${b.naics}` : '', b.setAside && b.setAside !== 'none' ? tx[`bdSet_${b.setAside}`] ?? b.setAside : ''].filter(Boolean).join(' · ')}</P>
        <P style={{ fontSize: 13 }} testID="bid-dates">{[b.dueAt ? `${t.bdResponseDue} ${dateTime(b.dueAt, locale)}` : t.bdNoDue, b.questionsDueAt ? `${t.bdQuestionsDue} ${day(b.questionsDueAt, locale)}` : '',
          b.estValueCents != null ? `${t.bdEstimated} ${money(b.estValueCents, locale)}` : '', b.awardValueCents != null ? `${t.bdAwarded} ${money(b.awardValueCents, locale)}` : ''].filter(Boolean).join(' · ')}</P>
        {b.sourceUrl ? <Button small kind="line" title={t.bdOpenSol} onPress={() => Linking.openURL(b.sourceUrl!)} testID="bid-source" /> : null}
        {b.notes ? <P style={{ fontSize: 14 }}>{b.notes}</P> : null}
        {b.checklist.map(c => <Chip key={c.label} label={chk(c.label)} active={e.done.includes(c.label)} testID="bid-check"
          onPress={() => setEdit({ ...edit, [b.id]: { ...e, done: e.done.includes(c.label) ? e.done.filter(x => x !== c.label) : [...e.done, c.label] } })} />)}
        <P muted style={{ fontSize: 13 }}>{t.bdStatus}</P>
        <Row style={{ marginBottom: 6 }}>{STATUS.map(k => <Chip key={k} label={tx[`bdSt_${k}`]!} active={e.status === k} onPress={() => setEdit({ ...edit, [b.id]: { ...e, status: k } })} testID={`bid-status-${k}`} />)}</Row>
        <Field label={t.bdAwardAmt} value={e.award} onChangeText={v => setEdit({ ...edit, [b.id]: { ...e, award: v } })} keyboardType="decimal-pad" maxLength={14} testID="bid-award" />
        <Button small kind="line" title={t.bdUpdate} disabled={!!e.award.trim() && parseDollars(e.award) == null} onPress={update(b)} testID="bid-update" />
      </Card>; }) : <P muted testID="bids-none">{tab === 'open' ? t.bdNoOpen : t.bdNoClosed}</P>) : null}

      {tab === 'add' ? <Card testID="bid-form">
        <H2>{t.bdAdd}</H2>
        <Field label={t.bdTitleField} value={f.title} onChangeText={v => setF({ ...f, title: v })} maxLength={200} testID="bid-title" />
        <Field label={t.bdAgency} value={f.agency} onChangeText={v => setF({ ...f, agency: v })} maxLength={200} testID="bid-agency" />
        <P muted style={{ fontSize: 13 }}>{t.bdLevelLbl}</P>
        <Row style={{ marginBottom: 8 }}>{LEVELS.map(k => <Chip key={k} label={tx[`bdLvl_${k}`]!} active={f.level === k} onPress={() => setF({ ...f, level: k })} testID={`bid-level-${k}`} />)}</Row>
        <Field label={t.bdSolNo} value={f.solicitationNo} onChangeText={v => setF({ ...f, solicitationNo: v })} maxLength={80} testID="bid-sol" />
        <Field label={t.bdNaics} value={f.naics} onChangeText={v => setF({ ...f, naics: v })} keyboardType="number-pad" maxLength={6} testID="bid-naics" />
        <P muted style={{ fontSize: 13 }}>{t.bdSetAside}</P>
        <Row style={{ marginBottom: 8 }}>{SET.map(k => <Chip key={k} label={tx[`bdSet_${k}`]!} active={f.setAside === k} onPress={() => setF({ ...f, setAside: k })} testID={`bid-set-${k}`} />)}</Row>
        <Row><Field label={t.bdDueDate} value={f.dueD} onChangeText={v => setF({ ...f, dueD: v })} maxLength={10} testID="bid-due-date" />
          <Field label={t.bdDueTime} value={f.dueT} onChangeText={v => setF({ ...f, dueT: v })} maxLength={5} testID="bid-due-time" /></Row>
        <Row><Field label={t.bdQDate} value={f.qD} onChangeText={v => setF({ ...f, qD: v })} maxLength={10} testID="bid-q-date" />
          <Field label={t.bdQTime} value={f.qT} onChangeText={v => setF({ ...f, qT: v })} maxLength={5} testID="bid-q-time" /></Row>
        <Field label={t.bdLink} value={f.sourceUrl} onChangeText={v => setF({ ...f, sourceUrl: v })} autoCapitalize="none" keyboardType="url" maxLength={500} testID="bid-url" />
        <Field label={t.bdEst} value={f.est} onChangeText={v => setF({ ...f, est: v })} keyboardType="decimal-pad" maxLength={14} testID="bid-est" />
        <Field label={t.bdNotes} value={f.notes} onChangeText={v => setF({ ...f, notes: v })} multiline maxLength={4000} testID="bid-notes" />
        <Button title={t.bdSave} disabled={!!bad} onPress={save} testID="bid-save" />
      </Card> : null}

      {tab === 'sources' ? <Card testID="bid-sources">
        <H2>{t.bdSourcesTitle}</H2>
        {SOURCES.map(([u, k]) => <Row key={u} style={{ justifyContent: 'space-between' }}>
          <P style={{ fontSize: 14, flex: 1 }}>{tx[`bdSrc_${k}`]}</P>
          <Button small kind="line" title={t.bdOpen} onPress={() => Linking.openURL(u)} testID="bid-source-open" />
        </Row>)}
        <P muted style={{ fontSize: 13 }}>{t.bdSourcesNote}</P>
      </Card> : null}
    </Screen>
  );
}

export default withMember(Bids, true);
