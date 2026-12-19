import Link from 'next/link';
import { api } from '@/lib/api';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Tag } from './Kit';

// RR-172 (LP-0052): a panel for each current sponsor with its tier, what it buys, how to get on its vendor list, its contact and its programs.
export async function SponsorVendors() {
  const r = await api<{ sponsors: any[] }>('/v1/spotlight/sponsors/vendor-list');
  if (!r.ok) return r.status === 403 ? null : <ApiNotice error={r} />;
  return (
    <div className="panel" data-testid="sponsor-vendors">
      <h2>Current sponsors and how to sell to them</h2>
      <p className="small muted">What each sponsor buys, how to get on its vendor list, and who to call.</p>
      {r.data.sponsors.length ? <div className="grid g2">{r.data.sponsors.map(s => { const v = s.vendor; return (
        <div key={s.businessId} className="panel" data-testid="sponsor-vendor" style={{ margin: 0 }}>
          <div className="row"><h3 style={{ margin: 0 }}>{s.name}</h3><Tag gold>{s.tier}</Tag></div>
          {v ? <>
            {v.buys ? <p><b>What they buy.</b> {v.buys}</p> : null}
            {v.vendorSteps ? <p><b>How to get on their vendor list.</b> {v.vendorSteps}</p> : null}
            {v.programsUrl ? <p data-testid="sponsor-programs"><b>Their supplier programs.</b> Listed on their own site at {v.programsUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}. Ask the contact below for details.</p> : null}
            {v.contactName || v.contactPhone ? <p data-testid="sponsor-vendor-contact"><b>Contact.</b> {[v.contactName, v.contactTitle].filter(Boolean).join(', ')}{v.contactPhone ? <> · <a href={`tel:${v.contactPhone.replace(/[^0-9+]/g, '')}`}>{v.contactPhone}</a></> : null}</p> : null}
          </> : <p className="small muted">This sponsor has not added its vendor details yet.</p>}
          <div className="row" style={{ justifyContent: 'flex-start', gap: 8 }}>
            <Link className="btn btn-line" href={`/sponsors/${s.slug}`}>View profile</Link>
          </div>
        </div>); })}</div> : <p className="muted">No active sponsors yet.</p>}
    </div>
  );
}

// The sponsor's own entry: owners and managers of a current sponsor fill it in. Blank fields are cleared.
export async function SponsorVendorForm({ businessId, back }: { businessId: string; back: string }) {
  const r = await api<any>(`/v1/spotlight/sponsors/vendor-info/${businessId}`);
  if (!r.ok || !r.data.currentSponsor) return null;
  const v = r.data.vendor ?? {};
  return (
    <Act path={`/v1/spotlight/sponsors/vendor-info/${businessId}`} method="PUT" back={back} className="panel" ok="vendorSaved">
      <h2 data-testid="sponsor-vendor-form">Your vendor details</h2>
      <p className="small muted">Members see this on the Sponsors page while you are a current sponsor. Leave a box blank to remove it.</p>
      <Field label="What your business buys" name="buys" type="textarea" rows={2} defaultValue={v.buys ?? ''} />
      <Field label="How to get on your vendor list" name="vendorSteps" type="textarea" rows={2} defaultValue={v.vendorSteps ?? ''} />
      <div className="grid g2"><Field label="Contact name" name="contactName" defaultValue={v.contactName ?? ''} /><Field label="Contact title" name="contactTitle" defaultValue={v.contactTitle ?? ''} /></div>
      <div className="grid g2"><Field label="Direct line" name="contactPhone" defaultValue={v.contactPhone ?? ''} /><Field label="Programs link (https)" name="programsUrl" defaultValue={v.programsUrl ?? ''} /></div>
      <Btn kind="gold">Save vendor details</Btn>
    </Act>
  );
}
