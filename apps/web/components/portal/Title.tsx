export function Title({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (<><h1>{children}</h1>{sub ? <p className="muted" style={{ margin: '0 0 10px' }}>{sub}</p> : null}<div className="goldline" /></>);
}
export function Stat({ n, label, gold }: { n: React.ReactNode; label: string; gold?: boolean }) {
  return <div className={`stat${gold ? ' gold' : ''}`}><div className="n">{n}</div><div className="l">{label}</div></div>;
}
