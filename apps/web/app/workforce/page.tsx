import { PageHead } from '@/components/Bits';
import { pageMeta } from '@/lib/seo';
import { api } from '@/lib/api';
import { ProgramUnderwriter } from '@/components/Underwriter';

export const metadata = pageMeta('Tax Credit Workforce', 'Hiring second chance workers in Dallas–Fort Worth: how the federal hiring tax credit works and where it stands, free fidelity bonding, Texas law on hiring people with records, and the organizations that place these workers.', '/workforce');
export const dynamic = 'force-dynamic';

// Steven, 19 December 2026 (03:13 UTC): a tax credit workforce tab for second chance hiring. Everything here comes from the IRS, the Texas
// Workforce Commission, the Texas statutes and the organizations' own published details. Checked 19 December 2026.
type Partner = { id: string; name: string; kind: string; area: string | null; what: string; website: string | null; phone: string | null; email: string | null; address: string | null; sourceUrl: string; checkedOn: string };
const KIND: Record<string, string> = { state_agency: 'State agency', workforce_board: 'Workforce board', nonprofit: 'Nonprofit', staffing: 'Staffing company' };
const day = (d: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d + 'T12:00:00Z'));
const host = (u: string) => u.replace(/^https:\/\//, '').replace(/\/$/, '');

export default async function Workforce() {
  const r = await api<{ partners: Partner[] }>('/v1/workforce/partners', { auth: false });
  const partners = r.ok ? r.data.partners : [];
  return (
    <>
      <PageHead eyebrow="Tax Credit Workforce" title="Hire people who are ready for a second chance"
        lede="A lot of good workers have a record. Here's what a business gets for hiring them, what the law in Texas says, and who in Dallas–Fort Worth will send you people who are ready to work." />
      <section className="section"><div className="wrap" style={{ display: 'grid', gap: 22 }}>
        <ProgramUnderwriter program="workforce" what="The Tax Credit Workforce program" />

        <div className="card" style={{ padding: 24 }} data-testid="wf-wotc">
          <h2>The federal hiring tax credit (WOTC)</h2>
          <p><b>Where it stands right now:</b> the Work Opportunity Tax Credit covers people who started work on or before December 31, 2025. Congress has not renewed it for people hired after that date. Bills to bring it back through 2030 (H.R. 6231 and S. 3265) were sent to committee on November 20, 2025 and have not passed. The Texas Workforce Commission says it will keep accepting and processing applications for hires after 2025. They sit on hold until Congress acts, and TWC tells employers not to hold back applications waiting for relief on the deadline.</p>
          <p><b>How it works when it's in effect:</b> a business that hires someone from a target group can take a credit against its federal income tax. One target group is people with a felony conviction who are hired within one year of the conviction or of being released from prison.</p>
          <ul>
            <li>40% of the first $6,000 in first-year wages, so up to $2,400 per hire, when the person works at least 400 hours.</li>
            <li>25% of those wages when the person works at least 120 hours but less than 400.</li>
          </ul>
          <p><b>The paperwork, in order:</b></p>
          <ol>
            <li>You and the applicant fill out IRS Form 8850 on or before the day you make the job offer.</li>
            <li>Within 28 days of the person's first day, send Form 8850 and ETA Form 9061 to the Texas Workforce Commission WOTC unit.</li>
            <li>Once the state certifies the hire, claim the credit with IRS Form 5884 and Form 3800 on your business tax return.</li>
          </ol>
          <p className="small muted">This is general information from the IRS and the Texas Workforce Commission, not tax advice. Your tax preparer can tell you what applies to your business.</p>
        </div>

        <div className="card" style={{ padding: 24 }} data-testid="wf-bonding">
          <h2>Free fidelity bonding</h2>
          <p>Worried about theft? Texas gives you a free bond for six months when you hire someone with a record. It covers dishonest acts like theft, usually up to $5,000, with no deductible. It doesn't cover poor work, injuries or accidents. After six months you can buy more coverage if the insurer agrees.</p>
          <p>You or the new hire asks for it at any Workforce Solutions office. Questions: Texas Workforce Commission, 800-628-5115.</p>
        </div>

        <div className="card" style={{ padding: 24 }} data-testid="wf-law">
          <h2>What Texas law says about hiring people with records</h2>
          <p>Texas Civil Practice and Remedies Code § 142.002 says a business generally can't be sued for negligent hiring or supervision just because an employee has a criminal conviction. There are exceptions, including when the business knew or should have known about the conviction and it was for a similar offense committed while doing the same kind of work, an offense listed in Article 42A.054 of the Code of Criminal Procedure, or a sexually violent offense. It also doesn't protect a business when the employee was convicted of fraud or misusing money or property and the job foreseeably involved handling other people's money or property.</p>
          <p className="small muted">This is a summary of the statute, not legal advice. Talk to your attorney about your situation.</p>
        </div>

        <div data-testid="wf-partners">
          <h2>Who will send you workers</h2>
          <p>These organizations place people with records with employers in Dallas–Fort Worth or help employers do it. Reach out to them directly. Each listing shows where we checked its details.</p>
          {partners.length ? <div className="grid g2">{partners.map(p => (
            <div key={p.id} className="card" style={{ padding: 20 }} data-testid="wf-partner">
              <b>{p.name}</b> <span className="tag">{KIND[p.kind] ?? p.kind}</span>{p.area ? <div className="small muted">{p.area}</div> : null}
              <p className="small" style={{ marginTop: 8 }}>{p.what}</p>
              <div className="small">{p.website ? <div>Website: {host(p.website)}</div> : null}{p.phone ? <div>Phone: {p.phone}</div> : null}{p.email ? <div>Email: {p.email}</div> : null}{p.address ? <div>{p.address}</div> : null}</div>
              <div className="small muted" style={{ marginTop: 6 }}>{`Checked ${day(p.checkedOn)} at ${host(p.sourceUrl)}`}</div>
            </div>))}</div> : <p className="muted">The office is putting this list together.</p>}
        </div>

        <div className="card" style={{ padding: 24 }} data-testid="wf-steps">
          <h2>How to get started</h2>
          <ol>
            <li>Call one of the organizations above and tell them what jobs you have open.</li>
            <li>Before you make the offer, fill out Form 8850 with the person and send it in within 28 days of their first day, even while the credit is waiting on Congress. Questions: TWC WOTC unit, 800-695-6879, wotc@twc.texas.gov.</li>
            <li>Ask your Workforce Solutions office for the free six-month bond.</li>
            <li>Post your openings on WorkInTexas.com, the state's job site.</li>
          </ol>
        </div>

        <div className="small muted" data-testid="wf-sources">
          <b>Where this comes from</b> (checked December 19, 2026): IRS, Work Opportunity Tax Credit page (irs.gov/wotc); Internal Revenue Code § 51; Congress.gov, H.R. 6231 and S. 3265 (119th Congress); Texas Workforce Commission, Work Opportunity Tax Credit, Fidelity Bonding and Second Chance Hiring pages (twc.texas.gov); Texas Civil Practice and Remedies Code § 142.002; each organization's listing as shown.
        </div>
      </div></section>
    </>
  );
}
