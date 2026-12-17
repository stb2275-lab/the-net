import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { Flash } from '@/components/portal/Kit';
import { LeadershipPanel } from './panel';

export const metadata = { title: 'Leadership portal' };
export default async function Leadership({ searchParams }: { searchParams: Promise<{ box?: string; thread?: string; view?: string; err?: string; ok?: string }> }) {
  await portalContext('/portal/leadership');
  const sp = await searchParams;
  return (<>
    <Title sub="Private mail between board members, administrators and leaders the office adds, with email buttons for your own email program.">Leadership portal</Title>
    <Flash sp={sp} />
    <LeadershipPanel base="/portal/leadership" sp={sp} />
  </>);
}
