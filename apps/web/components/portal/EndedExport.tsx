import { api } from '@/lib/api';

// RR-131 (S25-0581; matching member app R-133): after a membership ends (suspended, canceled, expired, or the application was not
// approved), the owner or a manager can download the business's records right away. Shows nothing for anyone else.
type E = { businessId: string; name: string; role: string; state: string; stateLabel: string };
export async function EndedExport() {
  const r = await api<{ businesses: E[] }>('/v1/privacy/ended-export');
  if (!r.ok || !r.data.businesses.length) return null;
  return (
    <div className="panel" data-testid="ended-export" style={{ marginBottom: 20 }}><h2>Download my data</h2>
      <p className="small muted">Your records stay yours after a membership ends. The download has your profile, the business record and member page, the membership and application, and the business CRM records. Document files and other people&apos;s sealed messages are not included. Downloading changes nothing.</p>
      {r.data.businesses.map(b => (
        <div key={b.businessId} className="row" data-testid="ended-export-row"><div><b>{b.name}</b><div className="small muted">{b.stateLabel}</div></div>
          <a className="btn btn-line" href={`/api/ended-export/${b.businessId}`} data-testid="ended-export-download">Download my data</a></div>))}
    </div>
  );
}
