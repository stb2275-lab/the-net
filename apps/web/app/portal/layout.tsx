import { SideNav } from '@/components/portal/SideNav';
import { portalContext } from '@/lib/portal';
import { PortalGate } from '@/components/portal/PortalGate';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Member portal', robots: { index: false, follow: false } };

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const { me, biz } = await portalContext();
  const staff = me.adminRoles.length > 0;
  const limited = !staff && !me.businesses.some(b => ['active', 'grace', 'past_due'].includes(b.membershipStatus ?? ''));
  return (
    <div className="portal">
      <SideNav name={me.user.displayName} business={biz?.name ?? null} limited={limited} staff={staff} />
      <div className="main"><PortalGate limited={limited} status={biz?.membershipStatus ?? null}>{children}</PortalGate></div>
    </div>
  );
}
