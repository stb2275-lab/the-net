import { LoginForm } from './LoginForm';
import { pageMeta } from '@/lib/seo';
export const metadata = pageMeta('Member login', 'Sign in to the THE NET member portal.', '/login');
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const safe = next && (next.startsWith('/portal') || next.startsWith('/like-this?')) ? next : '/portal';
  return (
    <section className="section dark" style={{ minHeight: '70vh' }}>
      <div className="wrap narrow">
        <div className="eyebrow">Members only</div>
        <h1>Welcome back</h1>
        <p className="lede">Sign in to the member portal.</p>
        <div className="panel" style={{ color: 'var(--ink)', marginTop: 24 }}><LoginForm next={safe} /></div>
      </div>
    </section>
  );
}
