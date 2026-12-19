import Link from 'next/link';

// Feature self-explanation audit N-09: the CRM tabs in three groups. The first three tabs stay in view; the rest sit under More.
const GROUPS: [string, [string, string][]][] = [
  ['Contacts and deals', [['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['appointments', 'Appointments'], ['inbox', 'Conversation inbox'], ['tickets', 'Support tickets']]],
  ['Getting leads', [['forms', 'Lead forms'], ['social', 'Social'], ['marketing', 'Marketing'], ['texas', 'Texas businesses']]],
  ['Reports', [['reports', 'Reports'], ['referral', 'Referral tracking']]],
];
const FIRST = 3;

export function CrmTabs({ current, extra = [], business = true }: { current: string; extra?: [string, string][]; business?: boolean }) {
  const chip = ([k, l]: [string, string]) => <Link key={k} className="chip" aria-current={current === k ? 'true' : undefined} href={`/portal/crm?tab=${k}`}>{l}</Link>;
  const groups: [string, [string, string][]][] = business ? [...GROUPS] : [];
  if (extra.length) groups.push(['Network office', extra]);
  const all = groups.flatMap(([, t]) => t);
  const first = all.slice(0, FIRST);
  const firstKeys = new Set(first.map(([k]) => k));
  const rest = groups.map(([g, t]) => [g, t.filter(([k]) => !firstKeys.has(k))] as [string, [string, string][]]).filter(([, t]) => t.length);
  const open = !firstKeys.has(current);
  return (
    <nav aria-label="Sections" data-testid="crm-tabs" style={{ marginBottom: 16 }}>
      <div className="chips">{first.map(chip)}</div>
      {rest.length ? (
        <details data-testid="crm-more" open={open || undefined} style={{ marginTop: 8 }}>
          <summary>More</summary>
          {rest.map(([g, t]) => <div key={g} data-testid="crm-group" style={{ marginTop: 8 }}><div className="small muted">{g}</div><div className="chips">{t.map(chip)}</div></div>)}
        </details>
      ) : null}
    </nav>
  );
}
