import Link from 'next/link';
import { redirect } from 'next/navigation';
import { token } from '@/lib/api';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Staff invitation', robots: { index: false } };
// RR-69: the staff invitation email links here. Accepting needs the invited person to be signed in, so it continues inside the portal.
export default async function TeamAccept({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const t = ((await searchParams).token ?? '').slice(0, 100);
  const next = `/portal/team-accept?token=${encodeURIComponent(t)}`;
  if (await token()) redirect(next);
  return (
    <section className="section dark" style={{ minHeight: '60vh' }}>
      <div className="wrap narrow" data-testid="team-accept-signin">
        <h1>Staff invitation</h1>
        <div className="panel" style={{ color: 'var(--ink)', marginTop: 24 }}>
          <p>Sign in with the email address the invitation was sent to, then accept it.</p>
          <Link className="btn btn-gold" href={`/login?next=${encodeURIComponent(next)}`}>Sign in to accept</Link>
        </div>
      </div>
    </section>
  );
}
