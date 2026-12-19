import React, { useState } from 'react';
import { Linking, Switch, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Card, Field, Button, ListItem, LoadState, Notice, Chip, Row, Eyebrow, Divider } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { errorText } from '../../../src/lib/errors';
import { money, day, dateTime } from '../../../src/lib/format';
import { WEB_URL } from '../../../src/lib/config';
import { color } from '../../../src/theme';
import { withMember } from '../../../src/components/membergate';

type Rule = { id: string; category: string; categoryName: string; rule: string; citation: string | null; result: 'pass' | 'fail' | 'unresolved' | 'inapplicable' };
type Detail = {
  project: { id: string; name: string; funder: string | null; opportunityNo: string | null; closeAt: string | null; pipeline: string; applicantType: string | null; noticeCheckedAt: string | null; noticeCheckNote: string | null };
  eligibility: { computed: 'pass' | 'fail' | 'unresolved' | null; typeStop: string | null };
  aiUse: { label: string; note: string };
  rules: Rule[];
  tasks: { id: string; title: string; owner: string | null; dueOn: string | null; done: boolean }[];
  evidence: { id: string; claimNo: string | null; claim: string; sourceTitle: string | null; approved: boolean; stale: boolean }[];
  award: { awardCents: number | null; totalSpentCents: number; remainingCents: number | null; flags: string[]; events: { id: string; kindName: string; title: string; dueOn: string | null }[]; note: string };
  releaseIssues: string[];
};
const CATS = ['applicant_type', 'geography', 'purpose', 'expenses', 'match', 'registrations', 'other'] as const;
const RESULTS = ['pass', 'fail', 'unresolved', 'inapplicable'] as const;

// One grant project on the phone: eligibility and the rules behind it, the notice recheck, tasks, evidence approval and the award record.
function GrantProject() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { data, error, loading, reload } = useLoad(() => api<Detail>(`/v1/grants/projects/${id}`), [id]);
  const ref = useLoad(() => api<{ ruleCategories: Record<string, string> }>('/v1/grants/reference', { auth: false }), [], 'grant-reference');
  const [note, setNote] = useState('');
  const [amend, setAmend] = useState(false);
  const [cat, setCat] = useState<(typeof CATS)[number]>('geography');
  const [rule, setRule] = useState('');
  const [cite, setCite] = useState('');
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const run = async (what: string, f: () => Promise<unknown>, ok?: string) => {
    setBusy(what); setMsg(null);
    try { await f(); if (ok) setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const base = `/v1/grants/projects/${id}`;
  const resLabel: Record<string, string> = { pass: t.resPass, fail: t.resFail, unresolved: t.resUnresolved, inapplicable: t.resNa };
  const elig: Record<string, string> = { pass: t.eligPass, fail: t.eligFail, unresolved: t.eligUnresolved };
  const p = data?.project;
  return (
    <Screen testID="grant" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {p && data ? <>
        <H1>{p.name}</H1>
        <P muted>{[p.funder, p.opportunityNo, p.closeAt ? `${t.closes} ${dateTime(p.closeAt, locale)}` : null, p.applicantType].filter(Boolean).join(' · ')}</P>
        {msg ? <Notice tone={msg.tone} testID="grant-result">{msg.text}</Notice> : null}
        <Card testID="grant-eligibility">
          <Eyebrow>{t.eligibility}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{data.eligibility.computed ? elig[data.eligibility.computed] : t.eligNone}</P>
          {data.eligibility.typeStop ? <Notice tone="error" testID="grant-typestop">{data.eligibility.typeStop}</Notice> : null}
          <Eyebrow>{t.aiUse}</Eyebrow>
          <P>{data.aiUse.label}</P>
          <P muted style={{ fontSize: 13 }}>{data.aiUse.note}</P>
        </Card>
        {data.releaseIssues.length ? <Card testID="grant-issues"><Eyebrow>{t.releaseIssues}</Eyebrow>{data.releaseIssues.map((x, i) => <P key={i} style={{ fontSize: 14 }}>{x}</P>)}</Card> : null}

        <H2>{t.rules}</H2>
        {data.rules.map(r => <Card key={r.id} testID="grant-rule">
          <Eyebrow>{r.categoryName}</Eyebrow>
          <P>{r.rule}</P>
          {r.citation ? <P muted style={{ fontSize: 13 }}>{r.citation}</P> : null}
          <Row>{RESULTS.map(x => <Chip key={x} testID={'rule-' + x} label={resLabel[x]!} active={r.result === x} onPress={() => run('rule', () => api(`${base}/rules/${r.id}`, { method: 'PATCH', body: { result: x } }))} />)}</Row>
        </Card>)}
        <Row style={{ marginBottom: 8 }}>{CATS.map(c => <Chip key={c} testID={'rcat-' + c} label={ref.data?.ruleCategories[c] ?? c} active={cat === c} onPress={() => setCat(c)} />)}</Row>
        <Field label={t.ruleText} value={rule} onChangeText={setRule} multiline maxLength={1000} testID="rule-text" />
        <Field label={t.citation} value={cite} onChangeText={setCite} maxLength={300} testID="rule-cite" />
        <Button kind="dark" testID="rule-save" title={t.addRule} busy={busy === 'addrule'} disabled={rule.trim().length < 3}
          onPress={() => run('addrule', () => api(`${base}/rules`, { body: { category: cat, rule: rule.trim(), citation: cite.trim() || undefined } }).then(() => { setRule(''); setCite(''); }), t.ruleSaved)} />

        <Divider />
        <H2>{t.noticeCheck}</H2>
        {p.noticeCheckedAt ? <P muted testID="grant-checked">{`${t.noticeChecked}: ${dateTime(p.noticeCheckedAt, locale)}${p.noticeCheckNote ? ' · ' + p.noticeCheckNote : ''}`}</P> : null}
        <Field label={t.noticeCheckNote} value={note} onChangeText={setNote} maxLength={1000} testID="check-note" />
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
          <Switch testID="check-amend" value={amend} onValueChange={setAmend} trackColor={{ true: color.gold500 }} />
          <P style={{ marginLeft: 8 }}>{t.amendmentFound}</P>
        </View>
        <Button kind="dark" testID="check-save" title={t.recordCheck} busy={busy === 'check'} disabled={note.trim().length < 3}
          onPress={() => run('check', () => api(`${base}/notice-check`, { body: { note: note.trim(), amendmentFound: amend } }).then(() => { setNote(''); setAmend(false); }), t.checkSaved)} />

        <Divider />
        <H2>{t.tasks}</H2>
        {data.tasks.map(k => <ListItem key={k.id} testID="grant-task" title={k.title} subtitle={[k.done ? t.doneTasks : null, k.owner, k.dueOn ? day(k.dueOn, locale) : null].filter(Boolean).join(' · ')}
          right={<P onPress={() => run('task', () => api(`${base}/tasks/${k.id}`, { method: 'PATCH', body: { done: !k.done } }))}>{k.done ? t.reopen : t.markDone}</P>} />)}
        <Field label={t.taskTitle} value={task} onChangeText={setTask} maxLength={300} testID="gtask-title" />
        <Button kind="dark" testID="gtask-save" title={t.addTask} busy={busy === 'addtask'} disabled={task.trim().length < 2}
          onPress={() => run('addtask', () => api(`${base}/tasks`, { body: { title: task.trim() } }).then(() => setTask('')), t.taskSaved)} />

        <Divider />
        <H2>{t.evidence}</H2>
        {data.evidence.length ? data.evidence.map(e => <ListItem key={e.id} testID="grant-evidence" title={`${e.claimNo ? e.claimNo + ' ' : ''}${e.claim}`}
          subtitle={[e.sourceTitle, e.approved ? t.approved : null, e.stale ? t.staleTag : null].filter(Boolean).join(' · ')}
          right={e.approved ? undefined : <P onPress={() => run('ev', () => api(`${base}/evidence/${e.id}/approve`, { method: 'POST' }))}>{t.approve}</P>} />) : <P muted>{t.noEvidence}</P>}

        <Divider />
        <H2>{t.award}</H2>
        {data.award.awardCents == null && !data.award.events.length ? <P muted>{t.noAward}</P> : <Card testID="grant-award">
          <P>{`${t.awardAmount}: ${money(data.award.awardCents, locale) || '—'} · ${t.spent}: ${money(data.award.totalSpentCents, locale)} · ${t.remaining}: ${money(data.award.remainingCents, locale) || '—'}`}</P>
          {data.award.events.map(ev => <P key={ev.id} style={{ fontSize: 14 }}>{`${ev.kindName}: ${ev.title}${ev.dueOn ? ' · ' + day(ev.dueOn, locale) : ''}`}</P>)}
        </Card>}
        {data.award.flags.map((f, i) => <Notice key={i} testID="grant-flag">{f}</Notice>)}
        <P muted style={{ fontSize: 13 }}>{data.award.note}</P>

        <Divider />
        <P muted>{t.stagesOnWebsite}</P>
        <Button kind="line" testID="grant-web" title={t.openOnWebsite} onPress={() => Linking.openURL(`${WEB_URL}/portal/grants?id=${p.id}`)} />
      </> : null}
    </Screen>
  );
}

export default withMember(GrantProject, false);
