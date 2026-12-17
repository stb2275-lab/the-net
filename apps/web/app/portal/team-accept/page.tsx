import Link from 'next/link';
import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { Act, Btn, Flash } from '@/components/portal/Kit';

// RR-69: accepts a staff invitation sent by email. The signed-in account must use the invited address and have it confirmed.
export default async function TeamAcceptPortal({ searchParams }: { searchParams: Promise<{ token?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const token = (sp.token ?? '').slice(0, 100);
  const { me } = await portalContext(`/portal/team-accept?token=${encodeURIComponent(token)}`);
  return (
    <>
      <Title sub="Accept the staff role you were invited to.">Staff invitation</Title>
      <div className="panel" data-testid="team-accept">
        {sp.ok ? <><p className="flash ok" role="status">The role is added to your account.</p><Link className="btn btn-gold" href="/portal/admin">Open Admin</Link></>
          : token.length < 20 ? <p>This link is not complete. Open the link from your invitation email again.</p>
          : <><Flash sp={{ err: sp.err }} /><p>You are signed in as {me.user.email}. The invitation works only for the address it was sent to, once that address is confirmed.</p>
            <Act path="/v1/associations/invites/accept" back={`/portal/team-accept?token=${encodeURIComponent(token)}`}><input type="hidden" name="token" value={token} /><Btn>Accept the invitation</Btn></Act></>}
      </div>
    </>
  );
}
