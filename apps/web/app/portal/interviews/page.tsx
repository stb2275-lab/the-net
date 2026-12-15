import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ModuleStatus } from '@/components/Bits';

export default async function Page() {
  await portalContext('/portal/interviews');
  return (
    <>
      <Title sub="Book and prepare for your Spotlight interview.">Interviews</Title>
      <ModuleStatus name="Interview scheduling service" detail="Interview requests, prep sheets and approvals are scheduled with the Spotlight module in Phase 3." />
    </>
  );
}
