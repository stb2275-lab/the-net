import { api } from '@/lib/api';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick } from '@/components/portal/Kit';

// RR-83 (S25-0449): the business team and what each role can do in the CRM. Only the owner adds, changes or removes people.
const ROLES: [string, string, string][] = [
  ['owner', 'Owner', 'Everything in the CRM, and manages the team.'],
  ['manager', 'Manager', 'Every contact and deal, pipelines, deletes and reassignment.'],
  ['sales_rep', 'Sales representative', 'Contacts and deals assigned to them or to no one; adds and updates those, cannot delete.'],
  ['assistant', 'Assistant', 'Reads the CRM and adds notes; cannot add or change contacts or deals.'],
  ['finance', 'Finance', 'Reads the CRM; cannot add or change contacts or deals.'],
];
const label = (r: string) => ROLES.find(x => x[0] === r)?.[1] ?? r;

export async function TeamPanel({ bizId, back }: { bizId: string; back: string }) {
  const r = await api<{ myRole: string; team: { userId: string; name: string; role: string; me: boolean }[] }>(`/v1/businesses/${bizId}/team`);
  if (!r.ok) return <ApiNotice error={r} />;
  const owner = r.data.myRole === 'owner';
  return (
    <div className="panel" data-testid="team-panel" id="team">
      <h2>Team and CRM roles</h2>
      {r.data.team.map(m => (
        <div key={m.userId} className="row" data-testid="team-member" data-role={m.role}><div><b>{m.name}</b>{m.me ? <span className="small muted"> (you)</span> : null}<div className="small muted">{label(m.role)}</div></div>
          {owner && !m.me && m.role !== 'owner' ? <Act path={`/v1/businesses/${bizId}/team/${m.userId}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act> : null}</div>
      ))}
      {owner ? <Act path={`/v1/businesses/${bizId}/team`} back={back} className="grid g3" >
        <Field label="Email of their THE NET account" name="email" type="email" required />
        <Pick label="Role" name="role" options={ROLES.filter(x => ['manager', 'sales_rep', 'assistant'].includes(x[0])).map(x => [x[0], x[1]] as [string, string])} defaultValue="sales_rep" required />
        <div style={{ alignSelf: 'end' }}><Btn kind="line">Add or change role</Btn></div>
      </Act> : <p className="small muted">Only the business owner adds or removes team members.</p>}
      <div className="small" style={{ marginTop: 10 }}>{ROLES.map(([k, l, d]) => <div key={k}><b>{l}:</b> {d}</div>)}</div>
      <p className="small muted">The person needs a THE NET account first. Adding someone who is already on the team changes their role.</p>
    </div>
  );
}
