import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api } from '@/lib/api';
import { initials } from '@/lib/format';
import { formAction } from '@/lib/act';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Find me someone like this' };

const KINDS = ['post', 'business', 'listing', 'spotlight', 'event'];
const REFINE: [string, string][] = [['local', 'Local'], ['national', 'National'], ['industry', 'Same industry'], ['product', 'Products'], ['service', 'Services'],
  ['partnership', 'Business partnership'], ['supplier', 'Supplier'], ['vendor', 'Vendor'], ['subcontractor', 'Subcontractor'], ['professional_services', 'Professional services'],
  ['customer', 'Customer opportunities']];

type Match = { businessId: string; name: string; slug: string; city: string | null; region: string | null; industry: string | null; verified: boolean;
  sponsored: { label: string } | null; reasons: string[];
  actions: { view: string; requestIntroduction: string | null; sendMessage: string | null; requestQuote: string | null; createReferral: string | null; inviteToCollaborate: string | null; saveBusiness: unknown; addToCrm: unknown } };

export default async function LikeThis({ searchParams }: { searchParams: Promise<{ kind?: string; id?: string; refine?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  if (!sp.kind || !KINDS.includes(sp.kind) || !sp.id || !/^[0-9a-f-]{36}$/.test(sp.id)) {
    // Opened without a starting point: choose a member business to start from.
    const d = await api<{ businesses: { id: string; name: string; city: string | null }[] }>('/v1/businesses?limit=50', { auth: false });
    const list = d.ok ? d.data.businesses : [];
    return (
      <section className="section">
        <div className="wrap narrow">
          <div className="eyebrow">Find me someone like this</div>
          <h1 style={{ marginTop: 6 }}>Find members like a business you know</h1>
          <p className="muted">Choose a member business and THE NET shows other members like it, with the reason each one was chosen. You can also start from any post, listing, Spotlight feature or event with its Find me someone like this link.</p>
          {list.length ? (
            <form method="get" action="/like-this" className="panel">
              <input type="hidden" name="kind" value="business" />
              <label className="fld"><span>Start from this member business</span>
                <select name="id" required defaultValue=""><option value="" disabled>Choose a business</option>{list.map(b => <option key={b.id} value={b.id}>{b.name}{b.city ? `, ${b.city}` : ''}</option>)}</select></label>
              <button className="btn btn-gold">Find members like this</button>
            </form>
          ) : <div className="notice">Member businesses appear here once they are approved.</div>}
          <p className="small muted"><Link href="/members">Browse the member directory</Link></p>
        </div>
      </section>
    );
  }
  const active = (sp.refine ?? '').split(',').filter(r => REFINE.some(([k]) => k === r));
  const r = await api<{ source: { label: string }; matches: Match[]; message: string | null; external: { note: string } }>(
    `/v1/matchmaker/like-this?kind=${sp.kind}&id=${sp.id}${active.length ? `&refine=${active.join(',')}` : ''}`);
  if (!r.ok && r.status === 404) notFound();
  const base = `/like-this?kind=${sp.kind}&id=${sp.id}`;
  const toggle = (k: string) => { const n = active.includes(k) ? active.filter(x => x !== k) : [...active, k]; return n.length ? `${base}&refine=${n.join(',')}` : base; };
  const back = active.length ? `${base}&refine=${active.join(',')}` : base;
  return (
    <section className="section">
      <div className="wrap">
        <div className="eyebrow">Find me someone like this</div>
        <h1 style={{ marginTop: 6 }}>{r.ok ? `Members like ${r.data.source.label}` : 'Members like this'}</h1>
        <p className="muted">Every result is a member of THE NET. Each one shows why it was chosen. Sponsorship never moves a business up the list, and sponsors are labeled.</p>
        <div className="chips" style={{ margin: '16px 0' }}>
          {REFINE.map(([k, l]) => <Link key={k} className="chip" aria-current={active.includes(k) ? 'true' : undefined} href={toggle(k)}>{l}</Link>)}
        </div>
        {sp.ok ? <div className="notice">Saved.</div> : null}
        {sp.err ? <div className="notice">{sp.err}</div> : null}
        {!r.ok ? <div className="notice">Matches cannot be loaded right now.</div> : r.data.matches.length ? (
          <div className="grid g2">
            {r.data.matches.map(m => (
              <article key={m.businessId} className="panel">
                <div className="member" style={{ marginBottom: 10 }}>
                  <div className="avatar">{initials(m.name)}</div>
                  <div><h2 style={{ margin: 0, fontSize: 20 }}>{m.name}</h2>
                    <div className="small muted">{[m.industry, [m.city, m.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</div>
                    <div style={{ marginTop: 6 }}>{m.verified ? <span className="tag gold">Verified member</span> : null} {m.sponsored ? <span className="tag">{m.sponsored.label}</span> : null}</div></div>
                </div>
                <div className="small"><b>Why this match</b></div>
                <ul className="small" style={{ margin: '4px 0 12px', paddingLeft: 18 }}>{m.reasons.map(x => <li key={x}>{x}</li>)}</ul>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <Link className="btn btn-gold" href={m.actions.view}>View business</Link>
                  {m.actions.requestIntroduction ? <>
                    <Link className="btn btn-quiet" href={m.actions.requestIntroduction}>Request introduction</Link>
                    <Link className="btn btn-quiet" href={m.actions.sendMessage!}>Send message</Link>
                    <Link className="btn btn-quiet" href={m.actions.requestQuote!}>Request quote</Link>
                    <Link className="btn btn-quiet" href={m.actions.createReferral!}>Create referral</Link>
                    <Link className="btn btn-quiet" href={m.actions.inviteToCollaborate!}>Invite to collaborate</Link>
                    <form action={formAction} style={{ display: 'inline' }}>
                      <input type="hidden" name="_path" value="/v1/ecosystem/saved" /><input type="hidden" name="_back" value={back} />
                      <input type="hidden" name="kind" value="business" /><input type="hidden" name="refId" value={m.businessId} />
                      <button className="btn btn-line">Save business</button>
                    </form>
                    {m.actions.addToCrm ? <form action={formAction} style={{ display: 'inline' }}>
                      <input type="hidden" name="_path" value="/v1/matchmaker/to-crm" /><input type="hidden" name="_back" value={back} />
                      <input type="hidden" name="_next" value="/portal/crm?contact={id}" /><input type="hidden" name="matchBusinessId" value={m.businessId} />
                      <button className="btn btn-line" data-testid="add-to-crm">Add to my CRM</button>
                    </form> : null}
                  </> : <Link className="btn btn-quiet" href={`/login?next=${encodeURIComponent(back)}`}>Sign in to connect</Link>}
                </div>
              </article>
            ))}
          </div>
        ) : <div className="panel"><p style={{ margin: 0 }}>{r.data.message}</p></div>}
        {r.ok ? <p className="small muted" style={{ marginTop: 18 }}>{r.data.external.note}</p> : null}
      </div>
    </section>
  );
}
