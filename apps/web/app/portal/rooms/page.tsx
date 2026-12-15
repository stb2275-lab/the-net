import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ModuleStatus } from '@/components/Bits';

export default async function Page() {
  await portalContext('/portal/rooms');
  return (
    <>
      <Title sub="Monthly pairings and industry rooms where members plan joint work.">Collaboration Rooms</Title>
      <ModuleStatus name="Collaboration Rooms service" detail="Rooms, monthly pairings and industry requests are built in the member app. The hosted service that runs them for the website is scheduled in Phase 4, and nothing is shown here until it is live." />
    </>
  );
}
