import { Empty, PageHead } from '@/components/Bits';
import { Icon } from '@/components/Icon';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Academy', 'Courses taught by approved members and partners. Education here is not legal, tax, investment or lending advice.', '/academy');
const CATS = ['Starting a business', 'Business funding education', 'Business credit', 'Government contracting', 'Grant writing', 'Sales and marketing', 'Artificial intelligence',
  'Social media growth', 'Real estate', 'Construction', 'Leadership', 'Business compliance', 'Accounting and financial literacy', 'Business operations'];

export default function Academy() {
  return (
    <>
      <PageHead eyebrow="Academy" title="Learn from people who have done it" lede="Courses taught by approved members and partners. Education here is not legal, tax, investment or lending advice." />
      <section className="section">
        <div className="wrap">
          <div className="grid g4" style={{ marginBottom: 40 }}>{CATS.map(c => <div key={c} className="card" style={{ padding: 18 }}><span style={{ color: 'var(--gold-700)' }}><Icon name="academy" /></span><div style={{ marginTop: 8 }}><b>{c}</b></div></div>)}</div>
          <Empty title="The first courses open with the founding class">Members see their progress, earn certificates and unlock courses as they move up levels.</Empty>
        </div>
      </section>
    </>
  );
}
