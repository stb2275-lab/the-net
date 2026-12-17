import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Icon } from '@/components/Icon';
import { Act, Btn, Field, Flash, Tag, Tabs, human } from '@/components/portal/Kit';
import { AiPermission } from '@/components/portal/AiPermission';

type Agent = { key: string; name: string; role: string; web: boolean; adminOnly: boolean; enabled: boolean; tasks: { index: number; title: string }[] };

export default async function Agents({ searchParams }: { searchParams: Promise<Awaited<SP> & { key?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/agents');
  const r = await api<{ provider: any; agents: Agent[] }>('/v1/agents');
  if (!r.ok) return (<><Title>AI agents</Title><ApiNotice error={r} /></>);
  const { provider, agents } = r.data;
  const live = provider.enabled && provider.keyConfigured;
  const tab = sp.tab ?? (sp.key ? 'chat' : 'agents');
  const a = agents.find(x => x.key === sp.key);
  return (
    <>
      <Title sub="Each assistant has its own chat and task list. Every answer is a draft that a person reviews, and the Supervisory Validator checks drafts before approval.">AI agents</Title>
      <Flash sp={sp} />
      {!live ? <p className="flash ok">{provider.note}</p> : null}
      <AiPermission back="/portal/agents" />
      <Tabs base={`/portal/agents?x=1${sp.key ? `&key=${sp.key}` : ''}`} current={tab} tabs={[['agents', 'All agents'], ...(a ? [['chat', a.name] as [string, string]] : []), ['runs', 'My drafts and reviews']]} />
      {tab === 'agents' && (
        <div className="grid g3">{agents.map(x => (
          <a key={x.key} href={`/portal/agents?key=${x.key}`} className="card" style={{ textDecoration: 'none' }}>
            <div className="ico"><Icon name="ai" /></div><h3>{x.name}</h3><p className="muted" style={{ margin: 0 }}>{x.role}</p>
            <div className="small" style={{ marginTop: 10 }}>{x.enabled ? <Tag gold>On</Tag> : <Tag>Switched off</Tag>} {x.web ? <Tag>Web research</Tag> : null} {x.adminOnly ? <Tag>Administrators</Tag> : null} <span className="muted">{x.tasks.length} tasks</span></div>
          </a>))}</div>)}
      {tab === 'chat' && a ? <Chat a={a} live={live} bizId={biz?.id ?? null} /> : null}
      {tab === 'runs' && <Runs />}
    </>
  );
}

async function Chat({ a, live, bizId }: { a: Agent; live: boolean; bizId: string | null }) {
  const back = `/portal/agents?key=${a.key}&tab=chat`;
  const [chat, ctx] = await Promise.all([api<{ messages: any[] }>(`/v1/agents/${a.key}/chat`), api<{ context: string }>(`/v1/agents/${a.key}/context${bizId ? `?businessId=${bizId}` : ''}`)]);
  const off = !live || !a.enabled;
  return (
    <div className="grid g2">
      <div className="panel"><h2>Chat with {a.name}</h2><p className="small muted">{a.role}</p>
        <div className="chat">{chat.ok && chat.data.messages.length ? chat.data.messages.map((m, i) => <div key={i} className={`bubble ${m.role}`}><div className="pre">{m.body}</div><div className="small muted">{dateParts(m.created_at).long}</div></div>)
          : <p className="muted">No messages yet.</p>}</div>
        {off ? <p className="small muted">{a.enabled ? 'The AI provider is off, so messages cannot be sent yet.' : 'An administrator has switched this agent off.'}</p> : (
          <Act path={`/v1/agents/${a.key}/chat`} back={back}>{bizId ? <input type="hidden" name="businessId" value={bizId} /> : null}
            <Field label="Message" name="message" type="textarea" rows={3} required /><Btn>Send</Btn></Act>)}
        {chat.ok && chat.data.messages.length ? <Act path={`/v1/agents/${a.key}/chat`} method="DELETE" back={back}><Btn kind="quiet">Clear this chat</Btn></Act> : null}
      </div>
      <div>
        <div className="panel"><h2>Tasks</h2>{a.tasks.length ? a.tasks.map(t => (
          <div key={t.index} className="row"><span>{t.title}</span>{off ? <Tag>Unavailable</Tag> : <Act path={`/v1/agents/${a.key}/tasks`} back={back} next="/portal/agents?tab=runs"><input type="hidden" name="taskIndex:n" value={t.index} />{bizId ? <input type="hidden" name="businessId" value={bizId} /> : null}<Btn kind="line">Run</Btn></Act>}</div>))
          : <p className="muted">This agent only checks other agents’ drafts.</p>}</div>
        <details className="panel"><summary><b>What this agent is given</b></summary><p className="small muted">Only data you can already see. Nothing is sent while the provider is off.</p>
          {ctx.ok ? <div className="pre small">{ctx.data.context}</div> : <ApiNotice error={ctx} />}</details>
      </div>
    </div>
  );
}

async function Runs() {
  const r = await api<{ runs: any[] }>('/v1/agents/runs');
  if (!r.ok) return <ApiNotice error={r} />;
  if (!r.data.runs.length) return <div className="panel"><p className="muted">No agent drafts yet.</p></div>;
  return (<>{r.data.runs.map(x => (
    <div key={x.id} className="panel"><h3>{x.title} <Tag gold>{human(x.status)}</Tag></h3>
      <div className="small muted">{x.agent} · {human(x.kind)} · {dateParts(x.createdAt).long}{x.model ? ` · ${x.model}` : ''}</div>
      {x.output ? <div className="pre" style={{ marginTop: 10 }}>{x.output}</div> : null}
      {x.validation ? <p className="small"><b>Validator: {human(x.validation.result)}.</b> {x.validation.notes}</p> : null}
      {x.status === 'draft' ? <div className="btns">
        {!x.validation && x.agent !== 'validator' ? <Act path={`/v1/agents/runs/${x.id}/validate`} back="/portal/agents?tab=runs"><Btn kind="line">Send to the Supervisory Validator</Btn></Act> : null}
        <Act path={`/v1/agents/runs/${x.id}/review`} back="/portal/agents?tab=runs"><input type="hidden" name="decision" value="approved" /><Btn>Approve</Btn></Act>
        <Act path={`/v1/agents/runs/${x.id}/review`} back="/portal/agents?tab=runs"><input type="hidden" name="decision" value="rejected" /><Btn kind="quiet">Reject</Btn></Act></div> : null}
    </div>))}</>);
}
