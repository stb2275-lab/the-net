import Link from 'next/link';
import { Act } from '@/components/portal/Kit';

export const metadata = { title: 'Confirm your email address', robots: { index: false } };
export const dynamic = 'force-dynamic';
// RR-69: the link in the confirmation email opens here. The member presses the button so a mail scanner opening the link does not use it up.
export default async function VerifyEmail({ searchParams }: { searchParams: Promise<{ token?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const token = (sp.token ?? '').slice(0, 100);
  return (
    <section className="section dark" style={{ minHeight: '60vh' }}>
      <div className="wrap narrow" data-testid="verify-email">
        <h1>Confirm your email address</h1>
        <div className="panel" style={{ color: 'var(--ink)', marginTop: 24 }}>
          {sp.ok ? <><p className="flash ok" role="status">Your email address is confirmed.</p><Link className="btn btn-gold" href="/portal">Open the member portal</Link></>
            : token.length < 20 ? <p>This link is not complete. Open the link from your confirmation email again.</p>
            : <>{sp.err ? <p className="flash bad" role="alert">{sp.err}</p> : null}
              <Act path="/v1/auth/verify-email" back={`/verify-email?token=${encodeURIComponent(token)}`}><input type="hidden" name="token" value={token} /><button className="btn btn-gold" type="submit">Confirm my email address</button></Act></>}
        </div>
      </div>
    </section>
  );
}
