// RR-166 (feature self-explanation audit, part F): a page can show its purpose line and up to four numbered steps under the title.
export function Title({ children, sub, steps }: { children: React.ReactNode; sub?: string; steps?: string[] }) {
  return (<><h1>{children}</h1>{sub ? <p className="muted" style={{ margin: '0 0 10px' }}>{sub}</p> : null}
    {steps?.length ? <p className="small" data-testid="how-steps" style={{ margin: '0 0 10px' }}>{steps.map((s, i) => <span key={i} style={{ marginRight: 14 }}><b>{i + 1}</b> {s}</span>)}</p> : null}
    <div className="goldline" /></>);
}
export function Stat({ n, label, gold }: { n: React.ReactNode; label: string; gold?: boolean }) {
  return <div className={`stat${gold ? ' gold' : ''}`}><div className="n">{n}</div><div className="l">{label}</div></div>;
}
