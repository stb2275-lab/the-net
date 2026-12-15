import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ModuleStatus } from '@/components/Bits';

export default async function Page() {
  await portalContext('/portal/scoreboard');
  return (
    <>
      <Title sub="Who shared whom, counted from real posts only.">Share Scoreboard</Title>
      <ModuleStatus name="Share Scoreboard service" detail="Shares are counted from real reposts on THE NET feed and from confirmed shares on connected social accounts. The counting service is scheduled with the Spotlight module in Phase 3." />
    </>
  );
}
