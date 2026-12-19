'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { openToUnpaid } from './SideNav';

// Click test W-01 (Steven, 19 December 2026 03:07 UTC): membership is paid. Until the first dues are paid, or the office lets the
// business in, the portal opens only the pages needed to finish joining; every member tool shows how to finish instead.
export function PortalGate({ limited, status, children }: { limited: boolean; status: string | null; children: React.ReactNode }) {
  const path = usePathname();
  if (!limited) return <>{children}</>;
  const why = status === 'suspended' || status === 'lapsed' || status === 'canceled' || status === 'rejected'
    ? 'Your membership is not active, so the member tools are closed.'
    : 'Your application is saved. Membership is paid, so the member tools open once your first dues are paid or the membership office lets your business in.';
  const banner = <div className="notice" data-testid="finish-joining"><b>{why}</b> <Link href="/join/pay">Go to the payment step</Link>. You can keep your profile current while you wait.</div>;
  if (openToUnpaid(path)) return <>{banner}{children}</>;
  return <div className="panel" data-testid="member-tool-closed"><h1>This is for paid members</h1>{banner}
    <p>Members use this page to work with other member businesses. <Link href="/portal">Back to your portal home</Link></p></div>;
}
