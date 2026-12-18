import Link from 'next/link';
import { okText } from '@/lib/okmsg';
import { statusMeaning } from '@/lib/status-meaning';
import { formAction } from '@/lib/act';

// Building blocks for portal pages. Forms post through formAction to the live API.
export function Act({ path, method = 'POST', back, next, bools, children, className, inline, id, ok }: { path: string; method?: string; back: string; next?: string; bools?: string[]; children: React.ReactNode; className?: string; inline?: boolean; id?: string; ok?: string }) {
  return (
    <form action={formAction} className={className} id={id} style={inline ? { display: 'inline' } : undefined}>
      <input type="hidden" name="_path" value={path} /><input type="hidden" name="_method" value={method} /><input type="hidden" name="_back" value={back} />
      {next ? <input type="hidden" name="_next" value={next} /> : null}
      {ok ? <input type="hidden" name="_ok" value={ok} /> : null}
      {bools?.length ? <input type="hidden" name="_bools" value={bools.join(',')} /> : null}
      {children}
    </form>
  );
}
export function Btn({ children, kind = 'gold' }: { children: React.ReactNode; kind?: 'gold' | 'line' | 'quiet' | 'dark' }) {
  return <button className={`btn btn-${kind}`}>{children}</button>;
}
export function Field({ label, name, type = 'text', required, placeholder, defaultValue, min, max, step, rows }: { label: string; name: string; type?: string; required?: boolean; placeholder?: string; defaultValue?: string | number; min?: number | string; max?: number | string; step?: string; rows?: number }) {
  return (
    <label className="fld"><span>{label}</span>
      {type === 'textarea' ? <textarea name={name} required={required} placeholder={placeholder} defaultValue={defaultValue} rows={rows ?? 4} />
        : <input name={name} type={type} required={required} placeholder={placeholder} defaultValue={defaultValue} min={min} max={max} step={step} />}
    </label>
  );
}
export function Pick({ label, name, options, required, defaultValue }: { label: string; name: string; options: ([string, string] | string)[]; required?: boolean; defaultValue?: string }) {
  return (
    <label className="fld"><span>{label}</span>
      <select name={name} required={required} defaultValue={defaultValue}>
        {!required ? <option value="">Choose</option> : null}
        {options.map(o => Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}
export function Check({ label, name, checked }: { label: string; name: string; checked?: boolean }) {
  return <label className="small chk"><input type="checkbox" name={name} defaultChecked={checked} /> {label}</label>;
}
export function Hidden({ name, value }: { name: string; value: string | number }) { return <input type="hidden" name={name} value={value} />; }
export function Flash({ sp }: { sp: { err?: string; ok?: string; okm?: string; okv?: string } }) {
  if (sp.err) return <div className="flash bad" role="alert">{sp.err}</div>;
  if (sp.ok) return <div className="flash ok" role="status">{okText(sp.okm, sp.okv) ?? 'Saved.'}</div>;
  return null;
}
export function Tag({ children, gold }: { children: React.ReactNode; gold?: boolean }) { return <span className={`tag${gold ? ' gold' : ''}`}>{children}</span>; }
export function StatusTag({ kind, status, label, gold }: { kind: string; status: string; label?: string; gold?: boolean }) {
  const m = statusMeaning(kind, status);
  return <span className="status-tag"><Tag gold={gold}>{label ?? human(status)}</Tag>{m ? <span className="small muted" data-testid="status-meaning"> {m}</span> : null}</span>;
}
export function Tabs({ base, current, tabs }: { base: string; current: string; tabs: [string, string][] }) {
  return <nav className="chips" aria-label="Sections">{tabs.map(([k, l]) => <Link key={k} className="chip" aria-current={current === k ? 'true' : undefined} href={`${base}${base.includes('?') ? '&' : '?'}tab=${k}`}>{l}</Link>)}</nav>;
}
export const human = (s: string | null | undefined) => (s ?? '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
