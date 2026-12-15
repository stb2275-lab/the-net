import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { money } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, human } from '@/components/portal/Kit';

export default async function Sponsors({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/sponsors');
  const [tiers, current, apps] = await Promise.all([api<{ tiers: any[] }>('/v1/spotlight/sponsors/tiers'), api<{ sponsors: any[] }>('/v1/spotlight/sponsors/current'),
    biz ? api<{ applications: any[] }>(`/v1/spotlight/sponsors/applications?businessId=${biz.id}`) : null]);
  return (
    <>
      <Title sub="Sponsorship tiers and current sponsors. Applying takes no payment; terms are agreed with the network office after approval.">Sponsors</Title>
      <Flash sp={sp} />
      <div className="grid g2">
        <div className="panel"><h2>Current sponsors</h2>{!current.ok ? <ApiNotice error={current} /> : current.data.sponsors.length ? current.data.sponsors.map(s => (
          <div key={s.slug} className="row"><b>{s.name}</b><Tag gold>{s.tier}</Tag></div>)) : <p className="muted">No active sponsors yet.</p>}</div>
        <div className="panel"><h2>Tiers</h2>{!tiers.ok ? <ApiNotice error={tiers} /> : tiers.data.tiers.length ? tiers.data.tiers.map(t => (
          <div key={t.id} className="row" style={{ alignItems: 'flex-start' }}><div><b>{t.name}</b><div className="small muted">{t.priceCents != null ? `${money(t.priceCents)} per ${t.interval}` : 'Price set by the network office'}</div>
            <ul className="small">{(t.benefits ?? []).map((b: string) => <li key={b}>{b}</li>)}</ul></div></div>)) : <p className="muted">The network office has not published tiers yet.</p>}</div>
      </div>
      {biz && tiers.ok && tiers.data.tiers.length ? (
        <div className="grid g2">
          <Act path="/v1/spotlight/sponsors/applications" back="/portal/sponsors" className="panel"><h2>Apply to sponsor</h2><input type="hidden" name="businessId" value={biz.id} />
            <Pick label="Tier" name="tierId" options={tiers.data.tiers.map(t => [t.id, t.name] as [string, string])} required /><Field label="Message to the network office" name="message" type="textarea" rows={3} /><Btn>Apply</Btn></Act>
          <div className="panel"><h2>Your applications</h2>{apps && apps.ok && apps.data.applications.length ? apps.data.applications.map(a => (
            <div key={a.id} className="row"><div><b>{a.tier}</b><div className="small muted">{a.decisionNote ?? ''}</div></div><Tag gold>{human(a.status)}</Tag></div>)) : <p className="muted">No applications.</p>}</div>
        </div>) : null}
    </>
  );
}
