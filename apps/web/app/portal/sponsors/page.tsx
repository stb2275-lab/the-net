import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ModuleStatus } from '@/components/Bits';

export default async function Page() {
  await portalContext('/portal/sponsors');
  return (
    <>
      <Title sub="Sponsor packages and the businesses that support the club.">Sponsors</Title>
      <ModuleStatus name="Sponsor service" detail="Sponsor tiers, applications and the sponsor strip are scheduled in Phase 3. Sponsor payments stay off until merchant terms are approved." />
    </>
  );
}
