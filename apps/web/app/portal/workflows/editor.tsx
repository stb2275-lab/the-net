import Link from 'next/link';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Title } from '@/components/portal/Title';
import { Act, Btn, Field, Pick, Flash, Tag, human } from '@/components/portal/Kit';

type Step = { id: string; type: string; name?: string; config: Record<string, unknown>; next?: string | null; branches?: unknown[]; else?: string | null };
type Def = { triggers: { type: string; filters?: unknown; config: Record<string, unknown> }[]; steps: Step[]; start: string | null; maxSendsPerContact?: number };
type Entry = { key: string; ghl: string; ghlCategory: string; status: string; note: string };

// Each change reads the saved definition, applies one edit, and saves it back. Publishing checks the whole definition on the server.
async function edit(form: FormData) {
  'use server';
  const biz = String(form.get('biz')), id = String(form.get('id')), op = String(form.get('op'));
  const back = `/portal/workflows?id=${id}`;
  const fail = (m: string) => redirect(`${back}&err=${encodeURIComponent(m)}`);
  const cur = await api<{ workflow: { definition: Def } }>(`/v1/crm/${biz}/workflows/${id}`);
  if (!cur.ok) fail(cur.message ?? cur.error);
  const def: Def = structuredClone((cur as any).data.workflow.definition);
  const json = (k: string): Record<string, unknown> | null => { const s = String(form.get(k) ?? '').trim(); if (!s) return {}; try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };
  const sid = String(form.get('stepId') ?? '');
  if (op === 'addTrigger') def.triggers.push({ type: String(form.get('type')), config: {} });
  else if (op === 'removeTrigger') def.triggers.splice(Number(form.get('index')), 1);
  else if (op === 'addStep' || op === 'saveStep') {
    const config = json('config'); if (!config) fail('Settings must be a JSON object, for example {"tag": "vip"}.');
    const next = String(form.get('next') ?? '') || null;
    if (op === 'addStep') {
      let n = def.steps.length + 1; while (def.steps.some(s => s.id === `s${n}`)) n++;
      const step: Step = { id: `s${n}`, type: String(form.get('type')), name: String(form.get('name') ?? '').trim() || undefined, config: config!, next };
      const last = def.steps.find(s => !s.next && !s.branches?.length && s.type !== 'goto' && s.type !== 'end');
      if (last && def.steps.length) last.next = step.id;
      def.steps.push(step); if (!def.start) def.start = step.id;
    } else {
      const s = def.steps.find(x => x.id === sid); if (!s) fail('That step no longer exists.');
      s!.name = String(form.get('name') ?? '').trim() || undefined; s!.config = config!; s!.next = next;
    }
  } else if (op === 'removeStep') {
    const gone = def.steps.find(s => s.id === sid);
    def.steps = def.steps.filter(s => s.id !== sid);
    for (const s of def.steps) { if (s.next === sid) s.next = gone?.next ?? null; if (s.else === sid) s.else = null; }
    if (def.start === sid) def.start = gone?.next ?? def.steps[0]?.id ?? null;
  } else if (op === 'start') def.start = sid || null;
  else if (op === 'limit') {
    const n = Number(form.get('maxSendsPerContact'));
    if (!Number.isInteger(n) || n < 1 || n > 200) fail('Enter a whole number from 1 to 200.');
    def.maxSendsPerContact = n;
  } else if (op === 'raw') {
    const s = String(form.get('definition') ?? ''); let v: Def;
    try { v = JSON.parse(s); } catch { return fail('The definition is not valid JSON.'); }
    Object.assign(def, v);
  }
  const r = await api(`/v1/crm/${biz}/workflows/${id}`, { method: 'PATCH', body: { definition: def, ...(form.get('wfName') ? { name: String(form.get('wfName')) } : {}) } });
  revalidatePath('/portal/workflows');
  if (!r.ok) fail(r.message ?? r.error);
  redirect(`${back}&ok=1`);
}

const H = ({ biz, id, op, children }: { biz: string; id: string; op: string; children?: React.ReactNode }) => (
  <form action={edit}><input type="hidden" name="biz" value={biz} /><input type="hidden" name="id" value={id} /><input type="hidden" name="op" value={op} />{children}</form>);

export async function Editor({ biz, id, sp }: { biz: string; id: string; sp: { err?: string; ok?: string } }) {
  const [r, cat] = await Promise.all([api<{ workflow: any; problems: string[]; versions: any[] }>(`/v1/crm/${biz}/workflows/${id}`), api<{ triggers: Entry[]; actions: Entry[] }>('/v1/crm/workflow-catalog')]);
  if (!r.ok) return <><Title>Automation</Title><ApiNotice error={r} /></>;
  const w = r.data.workflow; const def: Def = w.definition;
  const ready = (e: Entry) => e.status === 'built' || e.status === 'partial';
  const trig = cat.ok ? cat.data.triggers.filter(ready) : [], acts = cat.ok ? cat.data.actions.filter(ready) : [];
  const nameOf = (k: string, list: Entry[]) => list.find(e => e.key === k)?.ghl ?? human(k);
  const stepOpts: [string, string][] = def.steps.map(s => [s.id, `${s.id} · ${s.name ?? nameOf(s.type, acts)}`]);
  const back = `/portal/workflows?id=${id}`;
  return (
    <>
      <Title sub={`Status ${human(w.status)}${w.publishedVersion ? ` · live version ${w.publishedVersion}` : ''} · updated ${dateParts(w.updatedAt).long}`}>{w.name}</Title>
      <Flash sp={sp} />
      <p className="small"><Link href="/portal/workflows">All automations</Link></p>
      <div className={`panel${r.data.problems.length ? '' : ' ok-panel'}`}><h2>{r.data.problems.length ? 'Before it can be published' : 'Ready to publish'}</h2>
        {r.data.problems.length ? <ul className="small">{r.data.problems.map(p => <li key={p}>{p}</li>)}</ul> : <p className="small">Every trigger and step is available and connected.</p>}
        <div className="btns">
          <Act path={`/v1/crm/${biz}/workflows/${id}/publish`} back={back}><Btn>Publish</Btn></Act>
          {w.status === 'published' ? <Act path={`/v1/crm/${biz}/workflows/${id}/pause`} back={back}><Btn kind="quiet">Pause</Btn></Act> : null}
        </div></div>
      <div className="panel"><h2>Triggers</h2>
        {def.triggers.length ? def.triggers.map((t, i) => <div key={i} className="row"><div><b>{nameOf(t.type, trig)}</b>{t.filters ? <div className="small muted">With filters</div> : null}</div>
          <H biz={biz} id={id} op="removeTrigger"><input type="hidden" name="index" value={i} /><Btn kind="quiet">Remove</Btn></H></div>) : <p className="muted">No trigger yet.</p>}
        <H biz={biz} id={id} op="addTrigger"><div className="search"><select name="type" required aria-label="Trigger">{trig.map(t => <option key={t.key} value={t.key}>{t.ghlCategory}: {t.ghl}</option>)}</select><Btn kind="line">Add trigger</Btn></div></H>
      </div>
      <div className="panel"><h2>Steps</h2>
        {def.steps.map(s => (
          <details key={s.id} className="step"><summary><b>{s.id}</b> · {s.name ?? nameOf(s.type, acts)} {def.start === s.id ? <Tag gold>First step</Tag> : null}{s.next ? <span className="small muted"> then {s.next}</span> : s.branches?.length ? <span className="small muted"> branches</span> : <span className="small muted"> ends</span>}</summary>
            <H biz={biz} id={id} op="saveStep"><input type="hidden" name="stepId" value={s.id} />
              <div className="grid g2"><Field label="Step name" name="name" defaultValue={s.name ?? ''} /><Pick label="Then go to" name="next" options={stepOpts.filter(o => o[0] !== s.id)} defaultValue={s.next ?? ''} /></div>
              <Field label={`Settings for ${nameOf(s.type, acts)} (JSON)`} name="config" type="textarea" rows={4} defaultValue={JSON.stringify(s.config, null, 2)} />
              <div className="btns"><Btn kind="line">Save step</Btn></div></H>
            <div className="btns" style={{ marginTop: 6 }}>
              <H biz={biz} id={id} op="start"><input type="hidden" name="stepId" value={s.id} /><Btn kind="quiet">Make first step</Btn></H>
              <H biz={biz} id={id} op="removeStep"><input type="hidden" name="stepId" value={s.id} /><Btn kind="quiet">Remove step</Btn></H></div>
          </details>))}
        {!def.steps.length ? <p className="muted">No steps yet.</p> : null}
        <H biz={biz} id={id} op="addStep"><h3 style={{ marginTop: 16 }}>Add a step</h3>
          <div className="grid g3"><label className="fld"><span>Action</span><select name="type" required>{acts.map(a => <option key={a.key} value={a.key}>{a.ghlCategory}: {a.ghl}</option>)}</select></label>
            <Field label="Step name (optional)" name="name" /><Pick label="Then go to (optional)" name="next" options={stepOpts} /></div>
          <Field label="Settings (JSON, optional)" name="config" type="textarea" rows={3} placeholder='{"tag": "vip"}' /><Btn>Add step</Btn></H>
      </div>
      <div className="panel" data-testid="wf-send-limit"><h2>Message limit</h2>
        <p className="small muted">This automation sends at most this many emails and texts to one contact in total. Leaving and coming back into the automation, or a new published version, does not start the count again. Steps past the limit are skipped and marked blocked.</p>
        <H biz={biz} id={id} op="limit"><div className="search"><input name="maxSendsPerContact" type="number" min={1} max={200} required defaultValue={def.maxSendsPerContact ?? 20} aria-label="Most emails and texts to one contact" /><Btn kind="line">Save limit</Btn></div></H></div>
      <details className="panel"><summary><b>Advanced: edit the whole definition</b></summary>
        <H biz={biz} id={id} op="raw"><Field label="Definition (JSON)" name="definition" type="textarea" rows={14} defaultValue={JSON.stringify(def, null, 2)} /><Btn kind="line">Save definition</Btn></H></details>
    </>
  );
}
