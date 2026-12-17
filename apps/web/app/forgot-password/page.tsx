import Link from 'next/link';
import { Act, Field } from '@/components/portal/Kit';

export const metadata = { title: 'Reset your password', robots: { index: false } };
export const dynamic = 'force-dynamic';
// RR-69: asks for a password reset link. The answer is the same whether or not an account uses the address.
export default async function ForgotPassword({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  return (
    <section className="section dark" style={{ minHeight: '60vh' }}>
      <div className="wrap narrow" data-testid="forgot-password">
        <h1>Reset your password</h1>
        <div className="panel" style={{ color: 'var(--ink)', marginTop: 24 }}>
          {sp.ok ? <p className="flash ok" role="status">If an account uses that address, a reset link is on its way. The link works for one hour.</p>
            : <>{sp.err ? <p className="flash bad" role="alert">{sp.err}</p> : null}
              <Act path="/v1/auth/password/forgot" back="/forgot-password"><Field label="Email address" name="email" type="email" required /><button className="btn btn-gold" type="submit">Send me a reset link</button></Act></>}
          <p className="small" style={{ marginTop: 16 }}><Link href="/login">Back to sign in</Link></p>
        </div>
      </div>
    </section>
  );
}
