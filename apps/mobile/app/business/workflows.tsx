import React, { useState } from 'react';
import { View } from 'react-native';
import { PageIntro } from '../../src/components/pageintro';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, ListItem } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { day } from '../../src/lib/format';
import { useSession } from '../../src/lib/session';
import { withMember } from '../../src/components/membergate';

// CRM automations, the same as the website's /portal/workflows (/v1/crm/:biz/workflows and /v1/crm/workflow-catalog).
// Each edit reads the saved definition, applies one change and saves it back; publishing checks the whole definition on the server.
type Step = { id: string; type: string; name?: string; config: Record<string, unknown>; next?: string | null; branches?: unknown[]; else?: string | null };
type Def = { triggers: { type: string; filters?: unknown; config: Record<string, unknown> }[]; steps: Step[]; start: string | null; maxSendsPerContact?: number };
type Entry = { key: string; ghl: string; ghlCategory: string; status: 'built' | 'partial' | 'planned' | 'external'; note: string };
type Catalog = { triggers: Entry[]; actions: Entry[] };
type Flow = { id: string; name: string; status: string; definition: Def; publishedVersion: number | null; updatedAt: string; activeEnrollments?: number; completedEnrollments?: number };
type Msg = { tone: 'ok' | 'error'; text: string } | null;
const STATUSES = ['built', 'partial', 'planned', 'external', 'not_offered'] as const;
class LocalProblem extends Error {}
const ready = (e: Entry) => e.status === 'built' || e.status === 'partial';

function useCatalog() {
  return useLoad(() => api<Catalog>('/v1/crm/workflow-catalog'), [], 'wf-catalog');
}

function Picker({ items, value, onPick, prefix }: { items: Entry[]; value: string; onPick: (k: string) => void; prefix: string }) {
  const cats = [...new Set(items.map(e => e.ghlCategory))];
  return <>{cats.map(c => <View key={c} style={{ marginBottom: 6 }}>
    <P muted style={{ fontSize: 12, marginBottom: 2 }}>{c}</P>
    <Row>{items.filter(e => e.ghlCategory === c).map(e => <Chip key={e.key} label={e.ghl} active={value === e.key} onPress={() => onPick(e.key)} testID={`${prefix}-${e.key}`} />)}</Row>
  </View>)}</>;
}

function StepCard({ s, def, nameOf, busy, canEdit, save }: { s: Step; def: Def; nameOf: (k: string) => string; busy: boolean; canEdit: boolean; save: (fn: (d: Def) => string | null) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(s.name ?? ''); const [next, setNext] = useState(s.next ?? '');
  const [config, setConfig] = useState(JSON.stringify(s.config, null, 2));
  const tail = s.next ? `${t.wfThen} ${s.next}` : s.branches?.length ? t.wfBranches : t.wfEnds;
  return (
    <Card testID={`wf-step-${s.id}`}>
      <P style={{ fontWeight: '700' }}>{`${s.id} · ${s.name ?? nameOf(s.type)}`}</P>
      <P muted style={{ fontSize: 13 }}>{`${def.start === s.id ? t.wfFirst + ' · ' : ''}${tail}`}</P>
      {canEdit ? <Button small kind="line" title={open ? t.wfClose : t.wfEdit} onPress={() => setOpen(!open)} testID={`wf-step-open-${s.id}`} /> : null}
      {open ? <View style={{ marginTop: 8 }}>
        <Field label={t.wfStepName} value={name} onChangeText={setName} maxLength={120} testID={`wf-step-name-${s.id}`} />
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.wfGoTo}</P>
        <Row style={{ marginBottom: 8 }}>
          <Chip label={t.wfNone} active={!next} onPress={() => setNext('')} testID={`wf-step-next-${s.id}-none`} />
          {def.steps.filter(x => x.id !== s.id).map(x => <Chip key={x.id} label={x.id} active={next === x.id} onPress={() => setNext(x.id)} testID={`wf-step-next-${s.id}-${x.id}`} />)}
        </Row>
        <Field label={`${t.wfSettings} (JSON)`} value={config} onChangeText={setConfig} multiline autoCapitalize="none" autoCorrect={false} testID={`wf-step-config-${s.id}`} />
        <Row>
          <Button small title={t.wfSaveStep} busy={busy} onPress={() => save(d => {
            let c: unknown; try { c = config.trim() ? JSON.parse(config) : {}; } catch { return t.wfBadJson; }
            if (!c || typeof c !== 'object' || Array.isArray(c)) return t.wfBadJson;
            const x = d.steps.find(y => y.id === s.id); if (!x) return t.wfGone;
            x.name = name.trim() || undefined; x.config = c as Record<string, unknown>; x.next = next || null; return null;
          })} testID={`wf-step-save-${s.id}`} />
          {def.start !== s.id ? <Button small kind="line" title={t.wfMakeFirst} busy={busy} onPress={() => save(d => { d.start = s.id; return null; })} testID={`wf-step-first-${s.id}`} /> : null}
          <Button small kind="danger" title={t.wfRemoveStep} busy={busy} onPress={() => save(d => {
            const gone = d.steps.find(y => y.id === s.id);
            d.steps = d.steps.filter(y => y.id !== s.id);
            for (const y of d.steps) { if (y.next === s.id) y.next = gone?.next ?? null; if (y.else === s.id) y.else = null; }
            if (d.start === s.id) d.start = gone?.next ?? d.steps[0]?.id ?? null;
            return null;
          })} testID={`wf-step-remove-${s.id}`} />
        </Row>
      </View> : null}
    </Card>
  );
}

function Editor({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const biz = business!.id;
  const canEdit = business!.role === 'owner' || business!.role === 'manager';
  const { data, error, loading, reload } = useLoad(() => api<{ workflow: Flow; problems: string[]; versions: unknown[] }>(`/v1/crm/${biz}/workflows/${id}`), [biz, id], 'wf-' + id);
  const cat = useCatalog();
  const [msg, setMsg] = useState<Msg>(null); const [busy, setBusy] = useState(false);
  const [trig, setTrig] = useState(''); const [act, setAct] = useState('');
  const [add, setAdd] = useState({ name: '', next: '', config: '' });
  const [raw, setRaw] = useState<string | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setMsg(null); setBusy(true);
    try { await fn(); after?.(); setMsg({ tone: 'ok', text: t.gvDone }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); } finally { setBusy(false); }
  };
  // Read the saved definition fresh, apply one change, save it back (the website's editor does the same).
  const save = (change: (d: Def) => string | null, after?: () => void) => run(async () => {
    const cur = await api<{ workflow: Flow }>(`/v1/crm/${biz}/workflows/${id}`);
    const d: Def = JSON.parse(JSON.stringify(cur.workflow.definition));
    const problem = change(d); if (problem) throw new LocalProblem(problem);
    await api(`/v1/crm/${biz}/workflows/${id}`, { method: 'PATCH', body: { definition: d } });
  }, after);
  if (loading || error || !data) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  const w = data.workflow; const def = w.definition;
  const trigs = (cat.data?.triggers ?? []).filter(ready), acts = (cat.data?.actions ?? []).filter(ready);
  const trigName = (k: string) => trigs.find(e => e.key === k)?.ghl ?? k;
  const actName = (k: string) => acts.find(e => e.key === k)?.ghl ?? k;
  return (
    <>
      <Button small kind="line" title={t.wfAll} onPress={() => router.setParams({ id: undefined })} testID="wf-all" />
      <H2>{w.name}</H2>
      <P muted style={{ fontSize: 13 }} testID="wf-status">{`${t.wfStatus} ${tx[`wfSt_${w.status}`] ?? w.status}${w.publishedVersion ? ` · ${t.wfLive} ${w.publishedVersion}` : ''} · ${t.wfUpdated} ${day(w.updatedAt.slice(0, 10), locale)}`}</P>
      {msg ? <Notice tone={msg.tone} testID="wf-msg">{msg.text}</Notice> : null}
      <Card testID="wf-check">
        <H2>{data.problems.length ? t.wfBefore : t.wfReady}</H2>
        {data.problems.length ? data.problems.map(p => <P key={p} style={{ fontSize: 13 }} testID="wf-problem">{p}</P>) : <P style={{ fontSize: 13 }}>{t.wfReadyNote}</P>}
        {canEdit ? <Row style={{ marginTop: 8 }}>
          <Button small title={t.wfPublish} busy={busy} onPress={() => run(() => api(`/v1/crm/${biz}/workflows/${id}/publish`, { body: {} }))} testID="wf-publish" />
          {w.status === 'published' ? <Button small kind="line" title={t.wfPause} busy={busy} onPress={() => run(() => api(`/v1/crm/${biz}/workflows/${id}/pause`, { body: {} }))} testID="wf-pause" /> : null}
        </Row> : null}
      </Card>
      <H2>{t.wfTriggers}</H2>
      {def.triggers.length ? def.triggers.map((tr, i) => <Card key={i} testID="wf-trigger">
        <P style={{ fontWeight: '700' }}>{trigName(tr.type)}</P>
        {tr.filters ? <P muted style={{ fontSize: 13 }}>{t.wfFilters}</P> : null}
        {canEdit ? <Button small kind="line" title={t.wfRemove} busy={busy} onPress={() => save(d => { d.triggers.splice(i, 1); return null; })} testID={`wf-trigger-remove-${i}`} /> : null}
      </Card>) : <P muted testID="wf-no-trigger">{t.wfNoTrigger}</P>}
      {canEdit ? <Card testID="wf-add-trigger">
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.wfAddTrigger}</P>
        <Picker items={trigs} value={trig} onPick={setTrig} prefix="wf-trig" />
        <Button small title={t.wfAddTrigger} busy={busy} disabled={!trig} onPress={() => save(d => { d.triggers.push({ type: trig, config: {} }); return null; }, () => setTrig(''))} testID="wf-trigger-add" />
      </Card> : null}
      <H2>{t.wfSteps}</H2>
      {def.steps.length ? def.steps.map(s => <StepCard key={s.id + JSON.stringify(s)} s={s} def={def} nameOf={actName} busy={busy} canEdit={canEdit} save={save} />) : <P muted testID="wf-no-steps">{t.wfNoSteps}</P>}
      {canEdit ? <Card testID="wf-add-step">
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.wfAction}</P>
        <Picker items={acts} value={act} onPick={setAct} prefix="wf-act" />
        <Field label={t.wfStepNameOpt} value={add.name} onChangeText={v => setAdd({ ...add, name: v })} maxLength={120} testID="wf-add-name" />
        {def.steps.length ? <>
          <P style={{ fontSize: 13, marginBottom: 4 }}>{t.wfGoToOpt}</P>
          <Row style={{ marginBottom: 8 }}>
            <Chip label={t.wfNone} active={!add.next} onPress={() => setAdd({ ...add, next: '' })} testID="wf-add-next-none" />
            {def.steps.map(x => <Chip key={x.id} label={x.id} active={add.next === x.id} onPress={() => setAdd({ ...add, next: x.id })} testID={`wf-add-next-${x.id}`} />)}
          </Row></> : null}
        <Field label={t.wfSettingsOpt} value={add.config} onChangeText={v => setAdd({ ...add, config: v })} multiline autoCapitalize="none" autoCorrect={false} placeholder='{"tag": "vip"}' testID="wf-add-config" />
        <Button small title={t.wfAddStep} busy={busy} disabled={!act} onPress={() => save(d => {
          let c: unknown; try { c = add.config.trim() ? JSON.parse(add.config) : {}; } catch { return t.wfBadJson; }
          if (!c || typeof c !== 'object' || Array.isArray(c)) return t.wfBadJson;
          let n = d.steps.length + 1; while (d.steps.some(s => s.id === `s${n}`)) n++;
          const step: Step = { id: `s${n}`, type: act, name: add.name.trim() || undefined, config: c as Record<string, unknown>, next: add.next || null };
          const last = d.steps.find(s => !s.next && !s.branches?.length && s.type !== 'goto' && s.type !== 'end');
          if (last && d.steps.length) last.next = step.id;
          d.steps.push(step); if (!d.start) d.start = step.id;
          return null;
        }, () => { setAct(''); setAdd({ name: '', next: '', config: '' }); })} testID="wf-step-add" />
      </Card> : null}
      {/* Website RR-229 (V30I-0418): the most emails and texts this automation sends one contact, counted across re-entry and new versions. */}
      <Card testID="wf-send-limit">
        <H2>{t.wfLimitTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{t.wfLimitNote}</P>
        {canEdit ? <>
          <Field label={t.wfLimitLabel} value={limit ?? String(def.maxSendsPerContact ?? 20)} onChangeText={setLimit} keyboardType="number-pad" maxLength={3} testID="wf-limit" />
          <Button small kind="line" title={t.wfLimitSave} busy={busy} onPress={() => save(d => {
            const n = Number((limit ?? String(def.maxSendsPerContact ?? 20)).trim());
            if (!Number.isInteger(n) || n < 1 || n > 200) return t.wfLimitBad;
            d.maxSendsPerContact = n; return null;
          }, () => setLimit(null))} testID="wf-limit-save" />
        </> : <P testID="wf-limit-value">{`${t.wfLimitLabel}: ${def.maxSendsPerContact ?? 20}`}</P>}
      </Card>
      {canEdit ? <Card testID="wf-advanced">
        <Button small kind="line" title={t.wfAdvanced} onPress={() => setRaw(raw === null ? JSON.stringify(def, null, 2) : null)} testID="wf-raw-open" />
        {raw !== null ? <>
          <Field label={`${t.wfDefinition} (JSON)`} value={raw} onChangeText={setRaw} multiline autoCapitalize="none" autoCorrect={false} testID="wf-raw" />
          <Button small title={t.wfSaveDef} busy={busy} onPress={() => save(d => {
            let v: unknown; try { v = JSON.parse(raw); } catch { return t.wfBadDef; }
            if (!v || typeof v !== 'object' || Array.isArray(v)) return t.wfBadDef;
            Object.assign(d, v); return null;
          }, () => setRaw(null))} testID="wf-raw-save" />
        </> : null}
      </Card> : null}
    </>
  );
}

function CatalogList({ title, items, testID }: { title: string; items: Entry[]; testID: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const counts = items.reduce<Record<string, number>>((m, x) => ({ ...m, [x.status]: (m[x.status] ?? 0) + 1 }), {});
  return (
    <View testID={testID}>
      <H2>{title}</H2>
      <P muted style={{ fontSize: 13 }}>{STATUSES.map(s => `${tx[`wfAv_${s}`]} ${counts[s] ?? 0}`).join(' · ')}</P>
      {items.map(x => <ListItem key={x.key + x.ghl} title={x.ghl} subtitle={`${x.ghlCategory} · ${tx[`wfAv_${x.status}`]}${x.note ? ` · ${x.note}` : ''}`} testID={`${testID}-row`} />)}
    </View>
  );
}

function FlowList() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const flows = useLoad(() => business ? api<{ workflows: Flow[] }>(`/v1/crm/${business.id}/workflows`).then(r => r.workflows) : Promise.resolve(null), [business?.id], 'wf-list-' + (business?.id ?? ''));
  const cat = useCatalog();
  const [name, setName] = useState(''); const [msg, setMsg] = useState<Msg>(null); const [busy, setBusy] = useState(false);
  const canEdit = business?.role === 'owner' || business?.role === 'manager';
  const create = async () => {
    setMsg(null); setBusy(true);
    try {
      const r = await api<{ workflow: Flow }>(`/v1/crm/${business!.id}/workflows`, { body: { name: name.trim() } });
      setName(''); router.setParams({ id: r.workflow.id });
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <>
      <P muted>{t.wfIntro}</P>
      <PageIntro k="workflows" />
      {msg ? <Notice tone={msg.tone} testID="wf-msg">{msg.text}</Notice> : null}
      <H2>{t.wfYours}</H2>
      {!business ? <P muted testID="wf-nobiz">{t.wfNoBiz}</P> : <>
        {canEdit ? <Card testID="wf-create">
          <Field label={t.wfNewName} value={name} onChangeText={setName} maxLength={120} testID="wf-new-name" />
          <Button small title={t.wfCreate} busy={busy} disabled={!name.trim()} onPress={create} testID="wf-create-send" />
        </Card> : null}
        {flows.loading || flows.error ? <LoadState loading={flows.loading} error={flows.error} onRetry={flows.reload} hasData={false} />
          : flows.data?.length ? flows.data.map(w => <ListItem key={w.id} testID="wf-row" title={w.name}
            subtitle={`${tx[`wfSt_${w.status}`] ?? w.status} · ${t.wfUpdated} ${day(w.updatedAt.slice(0, 10), locale)} · ${w.activeEnrollments ?? 0} ${t.wfRunning} · ${w.completedEnrollments ?? 0} ${t.wfFinished}`}
            onPress={() => router.setParams({ id: w.id })} />)
          : <P muted testID="wf-empty">{t.wfEmpty}</P>}
      </>}
      {cat.loading || cat.error || !cat.data ? <LoadState loading={cat.loading} error={cat.error} onRetry={cat.reload} hasData={false} /> : <>
        <CatalogList title={t.wfTriggers} items={cat.data.triggers} testID="wf-cat-triggers" />
        <CatalogList title={t.wfActions} items={cat.data.actions} testID="wf-cat-actions" />
      </>}
    </>
  );
}

function Workflows() {
  const { business } = useSession();
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <Screen testID="workflows" edges={['bottom']}>{id && business ? <Editor id={id} /> : <FlowList />}</Screen>;
}

export default withMember(Workflows, true);
