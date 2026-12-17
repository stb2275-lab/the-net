import Link from 'next/link';
import { notFound } from 'next/navigation';
import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { Act, Btn, Field, Flash } from '@/components/portal/Kit';

// RR-69: a moderation notice links here so the member can appeal the decision. Another moderator decides the appeal.
export default async function Appeal({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  await portalContext(`/portal/appeal/${id}`);
  return (
    <>
      <Title sub="Tell the moderators why the decision should change. The reason was in your notice.">Appeal a moderation decision</Title>
      <div className="panel" data-testid="appeal">
        {sp.ok ? <><p className="flash ok" role="status">Your appeal is filed. You will get a notice when it is decided.</p><Link href="/portal/notifications">Back to notifications</Link></>
          : <><Flash sp={{ err: sp.err }} />
            <Act path="/v1/moderation/appeals" back={`/portal/appeal/${id}`}><input type="hidden" name="actionId" value={id} />
              <Field label="Your statement, at least 10 characters" name="statement" type="textarea" rows={6} required /><Btn>File my appeal</Btn></Act></>}
      </div>
    </>
  );
}
