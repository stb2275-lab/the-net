// RR-166 (feature self-explanation audit, part F): a page can show its purpose line and up to four numbered steps under the title.
export function Title({ children, sub, steps }: { children: React.ReactNode; sub?: string; steps?: string[] }) {
  return (<><h1>{children}</h1>{sub ? <p className="muted" style={{ margin: '0 0 10px' }}>{sub}</p> : null}
    {steps?.length ? <p className="small" data-testid="how-steps" style={{ margin: '0 0 10px' }}>{steps.map((s, i) => <span key={i} style={{ marginRight: 14 }}><b>{i + 1}</b> {s}</span>)}</p> : null}
    <div className="goldline" /></>);
}
// RR-168 (audit N-06): one shared line on the Members pages so a member can tell the five apart.
export function MembersLine() {
  return <p className="small" data-testid="members-line" style={{ margin: '0 0 14px' }}>Members finds anyone. Introductions asks for a warm connection. Referrals sends business. Networking shows your results and who to meet this week. Business Exchange is for quotes, jobs and trades.</p>;
}
export function Stat({ n, label, gold }: { n: React.ReactNode; label: string; gold?: boolean }) {
  return <div className={`stat${gold ? ' gold' : ''}`}><div className="n">{n}</div><div className="l">{label}</div></div>;
}
