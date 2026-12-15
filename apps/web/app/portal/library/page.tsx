import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ModuleStatus } from '@/components/Bits';

export default async function Page() {
  await portalContext('/portal/library');
  return (
    <>
      <Title sub="Clips, photos and stories ready to share.">Content Library</Title>
      <ModuleStatus name="Content Library service" detail="Approved clips and photos from Spotlight interviews appear here with share links. Media upload uses signed storage links that are switched on when storage is approved." />
    </>
  );
}
