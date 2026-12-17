import Link from 'next/link';
import { Act, Field } from '@/components/portal/Kit';

export const metadata = { title: 'Choose a new password', robots: { index: false } };
export const dynamic = 'force-dynamic';
// RR-69: the link in the password reset email opens here. Setting a new password signs out every other session.
export default async function ResetPassword({ searchParams }: { searchParams: Promise<{ token?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const token = (sp.token ?? '').slice(0, 100);
  return (
    <section className="section dark" style={{ minHeight: '60vh' }}>
      <div className="wrap narrow" data-testid="reset-password">
        <h1>Choose a new password</h1>
        <div className="panel" style={{ color: 'var(--ink)', marginTop: 24 }}>
          {sp.ok ? <><p className="flash ok" role="status">Your password is changed and your other sessions are signed out.</p><Link className="btn btn-gold" href="/login">Sign in</Link></>
            : token.length < 20 ? <p>This link is not complete. <Link href="/forgot-password">Ask for a new reset link</Link>.</p>
            : <>{sp.err ? <p className="flash bad" role="alert">{sp.err} <Link href="/forgot-password">Ask for a new reset link</Link>.</p> : null}
              <Act path="/v1/auth/password/reset" back={`/reset-password?token=${encodeURIComponent(token)}`}><input type="hidden" name="token" value={token} />
                <Field label="New password, at least 12 characters" name="password" type="password" required /><button className="btn btn-gold" type="submit">Save my new password</button></Act></>}
        </div>
      </div>
    </section>
  );
}
