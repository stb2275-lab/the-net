import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';

async function save(form: FormData) {
  'use server';
  const id = String(form.get('id'));
  await api(`/v1/businesses/${id}`, { method: 'PATCH', body: { displayName: String(form.get('name')).slice(0, 160), city: String(form.get('city')).slice(0, 80), summary: String(form.get('summary')).slice(0, 2000), servicesText: String(form.get('services')).slice(0, 4000) } });
  revalidatePath('/portal/profile');
}

export default async function Profile() {
  const { me, biz } = await portalContext('/portal/profile');
  if (!biz) return (<><Title>My Profile</Title><Empty title="No business on your account yet" action={{ href: '/join', label: 'Apply for membership' }} /></>);
  const b = await api<any>(`/v1/businesses/by-slug/${biz.slug}`);
  return (
    <>
      <Title sub="Saving updates your public member page.">My Profile</Title>
      {!b.ok ? <ApiNotice error={b} /> : (
        <form action={save} className="panel">
          <input type="hidden" name="id" value={biz.id} />
          <div className="grid g2" style={{ gap: 12 }}>
            <div className="field"><label>Your name</label><input value={me.user.displayName} readOnly /></div>
            <div className="field"><label htmlFor="name">Business</label><input id="name" name="name" defaultValue={b.data.business.name} required /></div>
            <div className="field"><label htmlFor="city">City</label><input id="city" name="city" defaultValue={b.data.business.city ?? ''} /></div>
            <div className="field"><label>Email</label><input value={me.user.email} readOnly /></div>
          </div>
          <div className="field"><label htmlFor="summary">Your story</label><textarea id="summary" name="summary" defaultValue={b.data.business.summary ?? ''} maxLength={2000} /></div>
          <div className="field"><label htmlFor="services">Services</label><textarea id="services" name="services" defaultValue={b.data.business.services ?? ''} maxLength={4000} /></div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><button className="btn btn-gold">Save</button><Link className="btn btn-quiet" href={`/m/${biz.slug}`}>View my public page</Link></div>
        </form>
      )}
    </>
  );
}
