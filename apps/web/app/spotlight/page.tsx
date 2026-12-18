import { SpotlightList } from '@/components/SpotlightList';
import { PageHead } from '@/components/Bits';
import { SponsoredSlot } from '@/components/SponsoredSlot';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Spotlight' };

export default function Spotlight() {
  return (
    <>
      <PageHead eyebrow="Spotlight of the Month" title="One member, told well" lede="Each month THE NET features one member business with a filmed story, a feature page and recognition at every event that month." />
      <SpotlightList />
      <SponsoredSlot slot="spotlight" />
    </>
  );
}
