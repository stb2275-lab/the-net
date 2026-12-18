import Link from 'next/link';
import { Feature, PageHead } from '@/components/Bits';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('About', "Members place each other on their own platforms and in front of each other's audiences. THE NET connects them through story pages, shared features, referrals and events.", '/about');

export default function About() {
  return (
    <>
      <PageHead eyebrow="About THE NET" title="A business network ecosystem for the people who build Dallas–Fort Worth" lede="Members place each other on their own platforms and in front of each other's audiences. THE NET connects them through story pages, shared features, referrals and events, then keeps an honest record of the business that comes from it." />
      <section className="section">
        <div className="wrap grid g3">
          <Feature icon="crest" title="By application">Every business is reviewed by the membership office before it is listed. Members see who they are dealing with.</Feature>
          <Feature icon="share" title="Visibility first">Members feature one another. A story page, a 45-second clip and shared audiences put every member in front of the network.</Feature>
          <Feature icon="impact" title="Revenue members report">Members report the revenue they generate from relationships made in THE NET, and the network adds it up for everyone to see.</Feature>
          <Feature icon="lock" title="Private by default">Each business keeps its own CRM, contacts and financial records. Network staff cannot browse them.</Feature>
          <Feature icon="community" title="A working community">Discussions, collaboration rooms, the Academy and events keep members connected between meetings.</Feature>
          <Feature icon="exchange" title="Members buy from members">Storefronts, the Business Wanted board and bartering keep spending inside the network.</Feature>
        </div>
        <div className="wrap" style={{ textAlign: 'center', marginTop: 48 }}><Link className="btn btn-gold" href="/join">Apply for membership</Link></div>
      </section>
    </>
  );
}
