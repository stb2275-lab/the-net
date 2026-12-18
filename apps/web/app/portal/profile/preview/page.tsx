import Link from 'next/link';
import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { Empty } from '@/components/Bits';

// RR-158 (S25-0093): see my public page at desktop and phone width before publishing. The frames load my own page in preview mode
// (drafts included, whether or not it is published); nothing here is shown to visitors.
const VIEWS = { desktop: { w: 1280, h: 800, scale: 0.62, label: 'Desktop' }, phone: { w: 390, h: 844, scale: 1, label: 'Phone' } } as const;

export default async function PagePreview({ searchParams }: { searchParams: Promise<{ view?: string; lang?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/profile/preview');
  if (!biz) return (<><Title>Preview my page</Title><Empty title="No business on your account yet" action={{ href: '/join', label: 'Apply for membership' }} /></>);
  const view = sp.view === 'phone' ? 'phone' : 'desktop'; const v = VIEWS[view];
  const lang = sp.lang === 'es' ? 'es' : 'en';
  const href = (x: string, l: string) => `/portal/profile/preview?view=${x}${l === 'es' ? '&lang=es' : ''}`;
  const src = `/m/${biz.slug}?preview=1${lang === 'es' ? '&lang=es' : ''}`;
  return (
    <>
      <Title>Preview my page</Title>
      <div className="panel" data-testid="page-preview">
        <p className="small muted">This is how your public page looks, including sections you have not published yet. Visitors see it only after you publish it from My Profile.</p>
        <div className="btns" style={{ marginBottom: 12 }}>
          {(['desktop', 'phone'] as const).map(x => <Link key={x} className={`btn ${x === view ? 'btn-dark' : 'btn-line'}`} href={href(x, lang)} aria-current={x === view ? 'page' : undefined} data-testid={`preview-${x}`}>{VIEWS[x].label}</Link>)}
          {(['en', 'es'] as const).map(l => <Link key={l} className={`btn ${l === lang ? 'btn-dark' : 'btn-quiet'}`} href={href(view, l)} aria-current={l === lang ? 'page' : undefined}>{l === 'es' ? 'Spanish' : 'English'}</Link>)}
          <Link className="btn btn-quiet" href={`/portal/profile${lang === 'es' ? '?lang=es' : ''}`}>Back to My Profile</Link>
        </div>
        <div style={{ width: Math.round(v.w * v.scale), height: Math.round(v.h * v.scale), maxWidth: '100%', overflow: 'hidden', border: '1px solid #d9d4c7', borderRadius: view === 'phone' ? 24 : 8, background: '#fff' }}>
          <iframe title={`${v.label} preview of my page`} src={src} width={v.w} height={v.h} data-testid="preview-frame" data-width={v.w}
            style={{ border: 0, transform: v.scale === 1 ? undefined : `scale(${v.scale})`, transformOrigin: 'top left' }} />
        </div>
      </div>
    </>
  );
}
