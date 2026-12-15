import Link from 'next/link';
import { Empty, PageHead } from '@/components/Bits';

export const metadata = { title: 'Spotlight' };

export default function Spotlight() {
  return (
    <>
      <PageHead eyebrow="Spotlight of the Month" title="One member, told well" lede="Each month the club features one member business with a filmed story, a feature page and recognition at every event that month." />
      <section className="section">
        <div className="wrap">
          <Empty title="The first Spotlight is announced at the founding event" action={{ href: '/members', label: 'Meet the members' }}>
            Spotlight members are chosen by the club from active members who agree to be featured. Past Spotlights are kept here.
          </Empty>
        </div>
      </section>
    </>
  );
}
