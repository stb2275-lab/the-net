import React, { useState } from 'react';
import { router } from 'expo-router';
import { P, H2, Card, Field, Button, Chip, Row, LoadState, Notice, Eyebrow } from './ui';
import { api, ApiError } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { money, parseDollars } from '../lib/format';
import { contactName, type Contact } from '../lib/crm';
import { en } from '../lib/strings';

type Stage = { key: string; name: string; probability?: number; terminal?: 'won' | 'lost' };
type Pipeline = { id: string; kind: string; name: string; stages: Stage[] };
type Deal = { id: string; pipelineId: string; stage: string; name: string; contactId: string | null; valueCents: number | null; probability: number | null; expectedClose: string | null; status: 'open' | 'won' | 'lost'; lossReason: string | null; govBidId?: string | null; grantProjectId?: string | null };

const enStage = en as unknown as Record<string, string>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A calendar date such as 2027-03-15 shown without a time zone shift. */
const closeDay = (v: string, locale: string) => new Intl.DateTimeFormat(locale === 'es' ? 'es-US' : 'en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(String(v).slice(0, 10) + 'T12:00:00Z'));

/** One deal card: where it stands, and a form to move it, give a loss reason and change the expected close. */
function DealCard({ d, stages, people, base, stageName, onSaved }: { d: Deal; stages: Stage[]; people: Map<string, string>; base: string; stageName: (s: Stage) => string; onSaved: (text: string) => void }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [stage, setStage] = useState(d.stage);
  const [reason, setReason] = useState('');
  const [close, setClose] = useState(d.expectedClose ? String(d.expectedClose).slice(0, 10) : '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lostStage = stages.find(s => s.key === stage)?.terminal === 'lost';
  const save = async () => {
    setErr(null);
    if (close && !DATE.test(close)) { setErr(t.dlBadDate); return; }
    if (lostStage && stage !== d.stage && reason.trim().length < 3) { setErr(t.dlNeedReason); return; }
    const body: Record<string, unknown> = {};
    if (stage !== d.stage) body.stage = stage;
    if (reason.trim()) body.lossReason = reason.trim();
    const was = d.expectedClose ? String(d.expectedClose).slice(0, 10) : '';
    if (close !== was) body.expectedClose = close || null;
    setBusy(true);
    try { await api(`${base}/opportunities/${d.id}`, { method: 'PATCH', body }); setReason(''); onSaved(t.dlSaved); }
    catch (e) { setErr(e instanceof ApiError && e.code === 'loss_reason_required' ? t.dlNeedReason : errorText(e, t)); }
    finally { setBusy(false); }
  };
  return (
    <Card testID="deal" label={d.name}>
      <P style={{ fontWeight: '700' }}>{d.name}{d.status !== 'open' ? ` · ${tx[`dlStatus_${d.status}`]}` : ''}</P>
      <P muted style={{ fontSize: 13 }} testID="deal-meta">{[d.valueCents != null ? money(d.valueCents, locale) : t.dlNoValue, d.contactId && people.has(d.contactId) ? people.get(d.contactId) : null, d.expectedClose ? `${t.dlCloseOn} ${closeDay(d.expectedClose, locale)}` : null].filter(Boolean).join(' · ')}</P>
      {d.contactId && people.has(d.contactId) ? <Button small kind="line" title={people.get(d.contactId)!} onPress={() => router.push(`/business/contact/${d.contactId}`)} testID="deal-contact" /> : null}
      {d.status === 'lost' && d.lossReason ? <P style={{ fontSize: 13 }} testID="deal-lost">{`${t.dlLostFor} ${d.lossReason}`}</P> : null}
      {d.govBidId || d.grantProjectId ? <>
        <P style={{ fontSize: 13, marginTop: 6 }} testID="deal-linked">{d.govBidId ? t.dlFollowsBid : t.dlFollowsGrant}</P>
        <Button small kind="line" title={d.govBidId ? t.dlOpenBids : t.dlOpenGrant} onPress={() => router.push(d.govBidId ? '/business/bids' : `/business/grant/${d.grantProjectId}`)} testID="deal-linked-open" />
      </> : <>
      <P muted style={{ fontSize: 13, marginTop: 6 }}>{t.dlMove}</P>
      <Row style={{ marginBottom: 6 }}>{stages.map(s => <Chip key={s.key} label={stageName(s)} active={stage === s.key} onPress={() => setStage(s.key)} testID={`deal-stage-${s.key}`} />)}</Row>
      {lostStage ? <Field label={t.dlReason} value={reason} onChangeText={setReason} maxLength={300} testID="deal-reason" /> : null}
      <Field label={t.dlClose} value={close} onChangeText={setClose} maxLength={10} testID="deal-close" />
      {err ? <Notice tone="error" testID="deal-error">{err}</Notice> : null}
      <Button small title={t.dlUpdate} busy={busy} onPress={save} testID="deal-save" />
      </>}
    </Card>
  );
}

/** The CRM Deals tab, matching the website's /portal/crm?tab=deals (RR-74): deals by stage of one pipeline, open value and the stage-weighted estimate, add a deal, move it. */
export function DealsTab({ biz, pipelineId, onPipeline }: { biz: string; pipelineId?: string; onPipeline: (id: string) => void }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const base = `/v1/crm/${biz}`;
  const { data, error, loading, offline, reload } = useLoad(async () => {
    // Website RR-148: deals of the chosen pipeline only, with open totals the API counts over every open deal.
    const [p, c] = await Promise.all([api<{ pipelines: Pipeline[] }>(`${base}/pipelines`), api<{ contacts: Contact[] }>(`${base}/contacts?limit=200`)]);
    const pid = (p.pipelines.find(x => x.id === pipelineId) ?? p.pipelines[0])?.id;
    const o = pid ? await api<{ opportunities: Deal[]; openSummary: { deals: number; valueCents: number; weightedCents: number } }>(`${base}/opportunities?pipelineId=${pid}`) : { opportunities: [] as Deal[], openSummary: { deals: 0, valueCents: 0, weightedCents: 0 } };
    return { pipelines: p.pipelines, deals: o.opportunities, summary: o.openSummary, contacts: c.contacts };
  }, [biz, pipelineId], `deals-${biz}-${pipelineId ?? ''}`);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [f, setF] = useState({ name: '', stage: '', contactId: '', find: '', value: '', close: '' });
  const [busy, setBusy] = useState(false);
  const pipe = data ? data.pipelines.find(p => p.id === pipelineId) ?? data.pipelines[0] : undefined;
  // Default stage names of the sales pipeline are shown in the member's language; a business's own stage names are shown as written.
  const stageName = (s: Stage) => (pipe?.kind === 'sales' && enStage[`dlSt_${s.key}`] === s.name ? tx[`dlSt_${s.key}`]! : s.name);
  const people = new Map<string, string>((data?.contacts ?? []).map(c => [c.id, contactName(c) || c.phone || '']));
  const add = async () => {
    if (!pipe) return;
    setMsg(null);
    if (f.close && !DATE.test(f.close)) { setMsg({ tone: 'error', text: t.dlBadDate }); return; }
    const cents = f.value.trim() ? parseDollars(f.value) : null;
    const open = pipe.stages.filter(s => !s.terminal);
    const body: Record<string, unknown> = { pipelineId: pipe.id, name: f.name.trim(), stage: f.stage || open[0]?.key };
    if (f.contactId) body.contactId = f.contactId;
    if (cents != null) body.valueCents = cents;
    if (f.close) body.expectedClose = f.close;
    setBusy(true);
    try { await api(`${base}/opportunities`, { body }); setF({ name: '', stage: '', contactId: '', find: '', value: '', close: '' }); setMsg({ tone: 'ok', text: t.dlSaved }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(false); }
  };
  if (!data) return <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={false} />;
  if (!pipe) return <P muted testID="deals-none">{t.dlNoPipeline}</P>;
  const deals = data.deals.filter(o => o.pipelineId === pipe.id);
  const { deals: openCount, valueCents: value, weightedCents: weighted } = data.summary;
  const q = f.find.trim().toLowerCase();
  const matches = q ? data.contacts.filter(c => [contactName(c), c.email, c.phone, c.companyName].filter(Boolean).join(' ').toLowerCase().includes(q)).slice(0, 6) : [];
  return (
    <>
      {data.pipelines.length > 1 ? <Row style={{ marginBottom: 8 }}>{data.pipelines.map(p => <Chip key={p.id} label={p.name} active={p.id === pipe.id} onPress={() => onPipeline(p.id)} testID="deals-pipeline" />)}</Row> : null}
      <Card testID="deals-stats">
        <Eyebrow>{pipe.name}</Eyebrow>
        <P testID="deals-open">{`${t.dlOpen}: ${openCount}`}</P>
        <P testID="deals-value">{`${t.dlValue}: ${money(value, locale)}`}</P>
        <P testID="deals-weighted">{`${t.dlWeighted}: ${money(weighted, locale)}`}</P>
      </Card>
      {msg ? <Notice tone={msg.tone} testID="deals-msg">{msg.text}</Notice> : null}
      <Card testID="deal-form">
        <H2>{t.dlNew}</H2>
        <Field label={t.dlName} value={f.name} onChangeText={v => setF({ ...f, name: v })} maxLength={200} testID="deal-name" />
        <P muted style={{ fontSize: 13 }}>{t.dlStage}</P>
        <Row style={{ marginBottom: 8 }}>{pipe.stages.filter(s => !s.terminal).map(s => <Chip key={s.key} label={stageName(s)} active={(f.stage || pipe.stages.find(x => !x.terminal)?.key) === s.key} onPress={() => setF({ ...f, stage: s.key })} testID={`deal-new-stage-${s.key}`} />)}</Row>
        <Field label={t.dlContact} value={f.find} onChangeText={v => setF({ ...f, find: v, contactId: '' })} autoCorrect={false} testID="deal-contact-find" />
        {f.contactId ? <Row style={{ marginBottom: 8 }}><Chip label={people.get(f.contactId) ?? ''} active onPress={() => setF({ ...f, contactId: '' })} testID="deal-contact-chosen" /></Row>
          : matches.length ? <Row style={{ marginBottom: 8 }}>{matches.map(c => <Chip key={c.id} label={contactName(c) || c.phone || ''} active={false} onPress={() => setF({ ...f, contactId: c.id, find: contactName(c) })} testID="deal-contact-pick" />)}</Row> : null}
        <Field label={t.dlValueField} value={f.value} onChangeText={v => setF({ ...f, value: v })} keyboardType="decimal-pad" testID="deal-value" />
        <Field label={t.dlClose} value={f.close} onChangeText={v => setF({ ...f, close: v })} maxLength={10} testID="deal-new-close" />
        <Button title={t.dlAdd} busy={busy} disabled={!f.name.trim()} onPress={add} testID="deal-add" />
      </Card>
      {pipe.stages.map(st => {
        const here = deals.filter(o => o.stage === st.key);
        return (
          <React.Fragment key={st.key}>
            <H2>{`${stageName(st)} · ${here.length}${typeof st.probability === 'number' ? ` · ${st.probability}% ${t.dlChance}` : ''}`}</H2>
            {here.length ? here.map(d => <DealCard key={`${d.id}-${d.stage}-${d.expectedClose}`} d={d} stages={pipe.stages} people={people} base={base} stageName={stageName} onSaved={text => { setMsg({ tone: 'ok', text }); reload(); }} />)
              : <P muted style={{ fontSize: 13 }}>{t.dlNone}</P>}
          </React.Fragment>
        );
      })}
      <P muted style={{ fontSize: 12 }}>{t.dlEstimates}</P>
    </>
  );
}
