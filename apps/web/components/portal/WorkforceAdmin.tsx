import { api } from '@/lib/api';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Hidden, Tag } from '@/components/portal/Kit';

// The office keeps the list of organizations on the Tax Credit Workforce page. Each entry needs the page where its details were checked.
type Partner = { id: string; name: string; kind: string; area: string | null; what: string; website: string | null; phone: string | null; email: string | null; address: string | null; sourceUrl: string; checkedOn: string; position: number; active: boolean };
const KINDS: [string, string][] = [['state_agency', 'State agency'], ['workforce_board', 'Workforce board'], ['nonprofit', 'Nonprofit'], ['staffing', 'Staffing company']];

function Fields({ p }: { p?: Partner }) {
  return <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
    <Field label="Name" name="name" required defaultValue={p?.name} /><Pick label="Kind" name="kind" options={KINDS} required defaultValue={p?.kind} /><Field label="Area served" name="area" defaultValue={p?.area ?? ''} />
    <Field label="What they do" name="what" required defaultValue={p?.what} /><Field label="Website (https://)" name="website" defaultValue={p?.website ?? ''} /><Field label="Phone" name="phone" defaultValue={p?.phone ?? ''} />
    <Field label="Email" name="email" type="email" defaultValue={p?.email ?? ''} /><Field label="Address" name="address" defaultValue={p?.address ?? ''} />
    <Field label="Where you checked these details (https://)" name="sourceUrl" required defaultValue={p?.sourceUrl} /><Field label="Checked on" name="checkedOn" type="date" required defaultValue={p?.checkedOn} />
    <Field label="Order on the page" name="position:n" type="number" min={0} defaultValue={p?.position ?? 100} />
  </div>;
}

export async function WorkforceAdmin({ back }: { back: string }) {
  const r = await api<{ partners: Partner[] }>('/v1/workforce/admin/partners');
  if (!r.ok) return <ApiNotice error={r} />;
  return (
    <div style={{ display: 'grid', gap: 16 }} data-testid="wf-admin">
      <p className="small muted">These organizations show on the public Tax Credit Workforce page. Only list details you checked on the organization's own site or an official listing.</p>
      {r.data.partners.map(p => <details key={p.id} className="card" style={{ padding: 16 }} data-testid="wf-admin-partner">
        <summary><b>{p.name}</b> {p.active ? <Tag>Shown</Tag> : <Tag>Hidden</Tag>} <span className="small muted">checked {p.checkedOn}</span></summary>
        <Act path={`/v1/workforce/admin/partners/${p.id}`} back={back}><Fields p={p} /><Btn kind="line">Save</Btn></Act>
        <Act path={`/v1/workforce/admin/partners/${p.id}/active`} back={back}><Hidden name="active:b" value={p.active ? 'false' : 'true'} /><Btn kind="quiet">{p.active ? 'Hide from the page' : 'Show on the page'}</Btn></Act>
      </details>)}
      <Act path="/v1/workforce/admin/partners" back={back} className="card" id="wf-new"><div style={{ padding: 16, display: 'grid', gap: 8 }}><h3>Add an organization</h3><Fields /><Btn>Add</Btn></div></Act>
    </div>
  );
}
