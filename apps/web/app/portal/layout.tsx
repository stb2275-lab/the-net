import { SideNav } from '@/components/portal/SideNav';
import { portalContext } from '@/lib/portal';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Member portal', robots: { index: false, follow: false } };

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const { me, biz } = await portalContext();
  return (
    <div className="portal">
      <SideNav name={me.user.displayName} business={biz?.name ?? null} />
      <div className="main">{children}</div>
    </div>
  );
}
