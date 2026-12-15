import Link from 'next/link';
import { Icon, type IconName } from './Icon';

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: { href: string; label: string } }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children ? <p className="small" style={{ maxWidth: 520, margin: '0 auto 12px' }}>{children}</p> : null}
      {action ? <Link className="btn btn-line" href={action.href}>{action.label}</Link> : null}
    </div>
  );
}
/** Shown when the API answered with an error or could not be reached. */
export function ApiNotice({ error }: { error: { status: number; error: string; message?: string } }) {
  if (error.status === 0) return <div className="notice">Live information is not available because THE NET service is not reachable right now.</div>;
  if (error.status === 401) return <div className="notice">Sign in to see this.</div>;
  if (error.status === 403) return <div className="notice">{error.message ?? 'This is open to active members and their teams.'}</div>;
  return <div className="notice">{error.message ?? 'This could not be loaded.'}</div>;
}
/** A module whose service is still being built. It states that plainly; no sample content is shown. */
export function ModuleStatus({ name, detail }: { name: string; detail: string }) {
  return (
    <div className="panel">
      <span className="status"><i />Connecting</span>
      <h2 style={{ marginTop: 10 }}>{name}</h2>
      <p className="muted" style={{ margin: 0 }}>{detail}</p>
    </div>
  );
}
export function Feature({ icon, title, children, href }: { icon: IconName; title: string; children: React.ReactNode; href?: string }) {
  const body = (<><div className="ico"><Icon name={icon} /></div><h3>{title}</h3><p className="muted" style={{ margin: 0 }}>{children}</p></>);
  return href ? <Link className="card" href={href}>{body}</Link> : <div className="card">{body}</div>;
}
export function PageHead({ eyebrow, title, lede, children }: { eyebrow: string; title: string; lede?: string; children?: React.ReactNode }) {
  return (
    <section className="dark section tight">
      <div className="wrap">
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        {lede ? <p className="lede">{lede}</p> : null}
        {children}
      </div>
    </section>
  );
}
export function SponsorStrip({ sponsors }: { sponsors: { name: string; tier: string }[] }) {
  return (
    <section className="sponsors" aria-label="Sponsors">
      <div className="wrap">
        <span className="lbl">Sponsors</span>
        {sponsors.length ? sponsors.map(s => <span key={s.name} className={`tile${s.tier === 'platinum' ? ' platinum' : ''}`}>{s.name}</span>)
          : <><span className="small muted">Founding sponsor positions are open.</span><Link className="btn btn-line" href="/sponsors">Become a sponsor</Link></>}
      </div>
    </section>
  );
}
