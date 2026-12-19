import { plural } from '@/lib/format';
import { Empty, PageHead } from '@/components/Bits';
import { Icon } from '@/components/Icon';
import { pageMeta } from '@/lib/seo';
import { api } from '@/lib/api';
import { ACADEMY_CATS, EDUCATION_ONLY } from '@/lib/academy';
import { underwriters, UnderwriterLine } from '@/components/Underwriter';

export const metadata = pageMeta('Academy', 'Courses presented by THE NET and taught by approved members and partners. Education only, not legal, tax, investment, lending or counseling advice.', '/academy');
export const dynamic = 'force-dynamic';

export default async function Academy() {
  const [r, uw] = await Promise.all([api<{ courses: any[] }>('/v1/classroom/catalog', { auth: false }), underwriters('academy')]);
  const courses = r.ok ? r.data.courses : [];
  const cats = ACADEMY_CATS.map(([k, l]) => ({ k, l, list: courses.filter(c => c.category === k) }));
  return (
    <>
      <PageHead eyebrow="Academy" title="Learn from people who have done it" lede="Courses presented by THE NET and taught by approved members and partners. Every instructor is reviewed by the education office, and credentials show only after they are checked." />
      <section className="section">
        <div className="wrap">
          <p className="small muted" data-testid="academy-notice">{EDUCATION_ONLY}</p>
          {courses.length ? cats.filter(c => c.list.length).map(c => (
            <div key={c.k} style={{ marginBottom: 32 }} data-testid="academy-cat">
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span style={{ color: 'var(--gold-700)' }}><Icon name="academy" /></span>{c.l}</h2>
              <UnderwriterLine u={uw.find(u => u.academyCategory === c.k)} what={`The ${c.l} category`} />
              <div className="grid g3">{c.list.map(x => (
                <div key={x.id} className="card" style={{ padding: 18 }} data-testid="academy-course"><b>{x.title}</b>{x.access !== 'free' ? <span className="tag" style={{ marginLeft: 8 }} data-testid="course-members">For members</span> : null}
                  <div className="small muted" style={{ marginTop: 4 }}>{x.teacher?.line ?? x.instructor} · {plural(x.lessons, 'lesson')}</div>
                  <p className="small" style={{ marginTop: 8 }}>{x.summary}</p>
                  {x.access === 'free' ? <a className="small" href={`/portal/classroom?id=${x.id}`}>Take this course</a>
                    : <a className="small" href={`/login?next=${encodeURIComponent(`/portal/classroom?id=${x.id}`)}`}>Members sign in to take it</a>}</div>))}</div>
            </div>)) : <Empty title="The first courses open with the founding class">Members see their progress, earn certificates and unlock courses as they move up levels.</Empty>}
          <div className="card" style={{ padding: 24, marginTop: 24 }} data-testid="academy-teach"><h2>Teach in the Academy</h2>
            <p>Members apply once to teach, as themselves or for their member business. The education office approves each instructor for specific categories and checks credentials. Each course says who teaches it, and any related service the instructor sells is disclosed on the course.</p>
            <a className="btn" href="/portal/classroom?tab=teach">Apply to teach</a></div>
        </div>
      </section>
    </>
  );
}
