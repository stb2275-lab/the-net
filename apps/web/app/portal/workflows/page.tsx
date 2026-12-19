import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import Link from 'next/link';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Flash } from '@/components/portal/Kit';
import { Editor } from './editor';

type Entry = { kind: string; ghlCategory: string; ghl: string; key: string; status: 'built' | 'partial' | 'planned' | 'external' | 'not_offered'; note: string };
const LABEL = { built: 'Ready', partial: 'Ready with a limit', planned: 'Coming in a later phase', external: 'Needs an outside account', not_offered: 'Not offered on THE NET' } as const;

function Catalog({ title, items }: { title: string; items: Entry[] }) {
  const counts = items.reduce<Record<string, number>>((m, x) => ({ ...m, [x.status]: (m[x.status] ?? 0) + 1 }), {});
  return (
    <div className="panel">
      <h2>{title}</h2>
      <p className="small muted">{(['built', 'partial', 'planned', 'external', 'not_offered'] as const).map(s => `${LABEL[s]} ${counts[s] ?? 0}`).join(' · ')}</p>
      <div style={{ overflowX: 'auto' }}>
        <table className="table"><thead><tr><th>Category</th><th>Name</th><th>Status</th><th>Detail</th></tr></thead>
          <tbody>{items.map(x => <tr key={x.key + x.ghl}><td>{x.ghlCategory}</td><td>{x.ghl}</td><td><span className={`tag${x.status === 'built' ? ' gold' : ''}`}>{LABEL[x.status]}</span></td><td className="small muted">{x.note}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

export default async function Workflows({ searchParams }: { searchParams: Promise<{ id?: string; err?: string; ok?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/workflows');
  if (biz && sp.id) return <Editor biz={biz.id} id={sp.id} sp={sp} />;
  const [cat, flows] = await Promise.all([
    api<{ triggers: Entry[]; actions: Entry[] }>('/v1/crm/workflow-catalog'),
    biz ? api<{ workflows: any[] }>(`/v1/crm/${biz.id}/workflows`) : Promise.resolve(null),
  ]);
  return (
    <>
      <Title sub="Set THE NET to do routine follow-up for you. Email and texts go only to contacts who gave permission." steps={['Pick a ready-made flow or start blank.', 'Choose what starts it, such as a new contact.', 'Choose what happens, such as a task or a drafted email.', 'Turn it on.']}>Automations</Title>
      <Flash sp={sp} />
      <div className="panel">
        <h2>Your automations</h2>
        {biz ? <Act path={`/v1/crm/${biz.id}/workflows`} back="/portal/workflows" next="/portal/workflows?id={id}"><div className="search" style={{ marginBottom: 10 }}><input name="name" required placeholder="New automation name" aria-label="New automation name" /><Btn>Create and edit</Btn></div></Act> : null}
        {!biz ? <p className="muted">Add your business to create automations.</p> : !flows ? null : !flows.ok ? <ApiNotice error={flows} /> : flows.data.workflows.length ? flows.data.workflows.map(w => (
          <div key={w.id} className="row"><div><Link href={`/portal/workflows?id=${w.id}`}><b>{w.name}</b></Link><div className="small muted">Updated {dateParts(w.updatedAt).long} · {w.activeEnrollments} running · {w.completedEnrollments} finished</div></div><span className={`tag${w.status === 'published' ? ' gold' : ''}`}>{w.status}</span></div>
        )) : <Empty title="No automations yet">Automations are built from the triggers and actions below.</Empty>}
      </div>
      {!cat.ok ? <ApiNotice error={cat} /> : <><Catalog title="Triggers" items={cat.data.triggers} /><Catalog title="Actions" items={cat.data.actions} /></>}
    </>
  );
}
