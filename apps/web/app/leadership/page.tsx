import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/api';
import { LoginForm } from '../login/LoginForm';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Leadership portal sign in', 'For THE NET board members, association administrators and leaders the office has added.', '/leadership');
// The leadership portal's own sign-in page. Leaders use their THE NET account; the portal itself checks that the account is a leader.
export default async function LeadershipLogin() {
  if (await currentUser()) redirect('/portal/leadership');
  return (
    <section className="section dark" style={{ minHeight: '70vh' }}>
      <div className="wrap narrow">
        <div className="eyebrow">Leadership</div>
        <h1>Leadership portal</h1>
        <p className="lede">For THE NET board members, association administrators and leaders the office has added. Sign in with your THE NET account.</p>
        <div className="panel" style={{ color: 'var(--ink)', marginTop: 24 }}><LoginForm next="/portal/leadership" /></div>
      </div>
    </section>
  );
}
