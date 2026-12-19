import { api } from '@/lib/api';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Check, Tag, human } from './Kit';
import { PrivateCredentialActions } from './PrivateCredentialActions';

// RR-211 (V30 0065): the verification center on Governance, Credentials. Members submit credentials with jurisdiction and scope; a reviewer
// outside the business names how each was checked; the owner asks for a representative identity check (in person or on a video call, no ID
// numbers or pictures); business verification needs a current identity check and a current company registration.
type Cred = { id: string; business: string; kind: string; issuer: string; jurisdiction: string | null; scope: string | null; numberLast4: string | null; expiresOn: string | null; validUntil: string | null;
  status: string; recordedStatus: string; verifyUrl: string | null; reviewNote: string | null; reviewMethod: string | null; hasEvidence: boolean; canManage: boolean; canReview: boolean };
type Req = { id: string; business: string; legalName: string; status: string; reviewNote: string | null; identityCurrent: boolean; registrationCurrent: boolean; identityIssuer: string; identityMethod: string;
  registrationIssuer: string; registrationJurisdiction: string; registrationScope: string; canReview: boolean };
type CredList = { kinds: string[]; methods: string[]; credentials: Cred[]; hasMore: boolean };
type Reqs = { business: { status: string; expires: string | null; renewFrom: string | null; canAsk: boolean } | null; requests: Req[]; hasMore: boolean };
const root = '/v1/governance', identity = 'Representative identity';
const METHOD: Record<string, string> = { issuer_lookup: 'Issuer lookup', issuer_confirmation: 'Confirmed with the issuer', document_review: 'Document reviewed', identity_sighting: 'Seen in person or on a video call' };
const STATUS: Record<string, string> = { submitted: 'Waiting for review', verified: 'Checked', rejected: 'Not accepted', expired: 'Check expired', withdrawn: 'Withdrawn', revoked: 'Check taken back', pending: 'Waiting for review', unverified: 'Not verified' };
const say = (s: string) => STATUS[s] ?? human(s);

function CredentialCard({ c, back, staff }: { c: Cred; back: string; staff: boolean }) {
  return (
    <div className="panel" data-testid="credential-card"><div className="row"><b>{c.kind}</b><Tag gold={c.status === 'verified'}>{say(c.status)}</Tag></div>
      <p className="small">{c.business}. {c.issuer}{c.jurisdiction ? `, ${c.jurisdiction}` : ''}</p>{c.scope ? <p>{c.scope}</p> : null}
      {c.numberLast4 ? <p className="small muted">Number ending {c.numberLast4}</p> : null}{c.expiresOn ? <p className="small muted">Issuer expiry {c.expiresOn}</p> : null}
      {c.validUntil && c.status === 'verified' ? <p className="small muted">Check good through {c.validUntil}</p> : null}{c.reviewMethod ? <p className="small muted">How it was checked: {METHOD[c.reviewMethod] ?? human(c.reviewMethod)}</p> : null}
      {c.reviewNote ? <p className="small">{c.reviewNote}</p> : null}{c.verifyUrl ? <a href={c.verifyUrl} target="_blank" rel="noopener noreferrer">Open the issuer lookup</a> : null}
      {c.canManage || staff ? <PrivateCredentialActions id={c.id} number={!!c.numberLast4} evidence={c.hasEvidence} /> : null}
      {staff && c.canReview && c.recordedStatus === 'submitted' ? <>
        <Act path={`${root}/credentials/${c.id}/review`} back={back}><input type="hidden" name="decision" value="verified" />
          <Pick label="How you checked it" name="method" required options={c.kind === identity ? [['identity_sighting', METHOD.identity_sighting!]] : [['issuer_lookup', METHOD.issuer_lookup!], ['issuer_confirmation', METHOD.issuer_confirmation!], ['document_review', METHOD.document_review!]]} />
          <Field label="Check good through (optional, up to 365 days)" name="validUntil" type="date" />
          <Field label="What you found (no ID or account numbers)" name="note" type="textarea" required /><Btn>Mark as checked</Btn></Act>
        <Act path={`${root}/credentials/${c.id}/review`} back={back}><input type="hidden" name="decision" value="rejected" /><Field label="Why it was not accepted" name="note" required /><Btn kind="line">Do not accept</Btn></Act></> : null}
      {staff && c.canReview && c.recordedStatus === 'verified' ? <Act path={`${root}/credentials/${c.id}/review`} back={back}><input type="hidden" name="decision" value="revoked" /><Field label="Why the check is taken back" name="note" required /><Btn kind="line">Take back the check</Btn></Act> : null}
      {!staff && c.canManage && ['submitted', 'verified', 'expired'].includes(c.recordedStatus) ? <Act path={`${root}/credentials/${c.id}/withdraw`} back={back}><Btn kind="quiet">Withdraw this credential</Btn></Act> : null}
    </div>
  );
}

function RequestCard({ r, back, staff, owner }: { r: Req; back: string; staff: boolean; owner: boolean }) {
  return (
    <div className="panel" data-testid="business-verification-request"><div className="row"><b>{r.business}</b><Tag gold={r.status === 'verified'}>{say(r.status)}</Tag></div><p>{r.legalName}</p>
      <p className="small">Representative identity: {r.identityCurrent ? 'current' : 'not current'}. {r.identityIssuer}. {METHOD[r.identityMethod] ?? human(r.identityMethod)}</p>
      <p className="small">Company registration: {r.registrationCurrent ? 'current' : 'not current'}. {r.registrationIssuer}, {r.registrationJurisdiction}</p><p>{r.registrationScope}</p>{r.reviewNote ? <p>{r.reviewNote}</p> : null}
      {r.status === 'submitted' && staff && r.canReview ? <>{r.identityCurrent && r.registrationCurrent ? <Act path={`${root}/business-verification/${r.id}/review`} back={back}><input type="hidden" name="decision" value="verified" />
          <Field label="What you confirmed about the legal name and authority" name="note" required /><Btn>Verify the business</Btn></Act> : null}
        <Act path={`${root}/business-verification/${r.id}/review`} back={back}><input type="hidden" name="decision" value="rejected" /><Field label="Why it was not accepted" name="note" required /><Btn kind="line">Do not accept</Btn></Act></> : null}
      {r.status === 'submitted' && !staff && owner ? <Act path={`${root}/business-verification/${r.id}/withdraw`} back={back}><Btn kind="line">Withdraw the request</Btn></Act> : null}
    </div>
  );
}

export async function VerificationCenter({ back, businessId, role, filter = 'submitted', offset = 0 }: { back: string; businessId: string | null; role?: string; filter?: string; offset?: number }) {
  const manages = !!businessId && ['owner', 'manager'].includes(role ?? '');
  const [mine, assets, requests, queue, bizQueue] = await Promise.all([
    manages ? api<CredList>(`${root}/credentials?businessId=${businessId}&offset=${offset}`) : null,
    manages ? api<{ assets: { id: string; name: string }[] }>(`${root}/credentials/evidence-options?businessId=${businessId}`) : null,
    manages ? api<Reqs>(`${root}/business-verification?businessId=${businessId}`) : null,
    api<CredList>(`${root}/credentials?queue=true&status=${encodeURIComponent(filter)}&offset=${offset}`),
    api<Reqs>(`${root}/business-verification?queue=true&offset=${offset}`)]);
  const ids = mine?.ok ? mine.data.credentials.filter(c => c.kind === identity && c.status === 'verified') : [];
  const regs = mine?.ok ? mine.data.credentials.filter(c => c.kind === 'Company registration' && c.status === 'verified') : [];
  const more = (queue.ok && queue.data.hasMore) || (mine?.ok && mine.data.hasMore) || (bizQueue.ok && bizQueue.data.hasMore);
  return (
    <div data-testid="verification-center">
      <p className="small muted">A credential you add is your own statement until someone outside your business checks it. Your public page shows only checked credentials you chose to show, and only while the check is current. Do not send ID numbers or pictures of an ID.</p>
      {!manages ? <p>Credentials are added by the owner or a manager of a business.</p> : <>
        <div className="grid g2">
          <div className="panel"><h2>Your credentials</h2>{mine?.ok ? mine.data.credentials.length ? mine.data.credentials.map(c => <CredentialCard key={c.id} c={c} back={back} staff={false} />) : <p className="muted">None on file.</p> : mine ? <ApiNotice error={mine} /> : null}</div>
          {mine?.ok ? <div>
            <Act path={`${root}/credentials`} back={back} bools={['showOnProfile']} className="panel"><h2>Add a credential</h2><input type="hidden" name="businessId" value={businessId!} />
              <Pick label="Type" name="kind" required options={mine.data.kinds.filter(k => k !== identity)} /><Field label="Issuer" name="issuer" required />
              <Field label="Where it applies (city, county or state)" name="jurisdiction" required /><Field label="What it covers" name="scope" required />
              <div className="grid g2"><Field label="License or policy number (kept private)" name="number" /><Field label="Issuer expiry" type="date" name="expiresOn" /></div>
              <Field label="Issuer lookup page" type="url" name="verifyUrl" placeholder="https://" />
              {assets?.ok && assets.data.assets.length ? <Pick label="Private scanned copy (optional)" name="evidenceMediaId" options={assets.data.assets.map(x => [x.id, x.name] as [string, string])} /> : null}
              <Check label="Show it on my public page once it is checked" name="showOnProfile:b" />
              <p className="small muted">The full number is encrypted. Only the last four characters are shown.</p><Btn>Send for review</Btn></Act>
            {role === 'owner' ? <Act path={`${root}/credentials`} back={back} className="panel"><h2>Ask for an identity check</h2><input type="hidden" name="businessId" value={businessId!} /><input type="hidden" name="kind" value={identity} />
              <Field label="Who issued your ID (for example, Texas DPS). Not the number" name="issuer" required /><Field label="Where it was issued" name="jurisdiction" required />
              <Field label="Your role at the business" name="scope" required />
              <p className="small muted">Someone at THE NET outside your business will see you and your ID in person or on a video call. Nothing about your ID is stored here.</p><Btn>Ask for an identity check</Btn></Act> : null}
          </div> : null}
        </div>
        <div className="panel" data-testid="business-verification"><h2>Business verification</h2>{requests?.ok ? <>
          <p><Tag gold={requests.data.business?.status === 'verified'}>{say(requests.data.business?.status ?? 'unverified')}</Tag></p>
          {requests.data.business?.expires ? <p className="small">Verified through {requests.data.business.expires}</p> : null}
          {requests.data.requests.map(r => <RequestCard key={r.id} r={r} back={back} staff={false} owner={role === 'owner'} />)}
          {role === 'owner' && requests.data.business && !requests.data.business.canAsk ? <p className="small muted" data-testid="verification-renew-later">You can ask to renew the check from {requests.data.business.renewFrom}, 30 days before it ends.</p> : null}
          {role === 'owner' && requests.data.business?.canAsk !== false && !requests.data.requests.some(r => r.status === 'submitted') ? (ids.length && regs.length ?
            <Act path={`${root}/business-verification`} back={back}><input type="hidden" name="businessId" value={businessId!} />
              <Pick label="Checked identity" name="identityCredentialId" required options={ids.map(c => [c.id, `${c.issuer}, through ${c.validUntil}`] as [string, string])} />
              <Pick label="Checked company registration" name="registrationCredentialId" required options={regs.map(c => [c.id, `${c.issuer}, through ${c.validUntil}`] as [string, string])} />
              <label className="small chk"><input type="checkbox" name="attest:b" value="true" required /> The legal name on file and my authority to act for the business are correct.</label><Btn>Ask to verify the business</Btn></Act>
            : <p className="muted">First get your identity and your company registration checked. Then you can ask to verify the business.</p>) : null}
        </> : requests ? <ApiNotice error={requests} /> : null}</div>
      </>}
      {queue.ok ? <div className="panel" data-testid="credential-queue"><h2>Credentials to review</h2>
        <nav className="chips">{['submitted', 'verified', 'expired', 'rejected', 'withdrawn', 'revoked', 'all'].map(f => <a key={f} className="chip" aria-current={filter === f ? 'true' : undefined} href={`${back}&filter=${f}`}>{f === 'all' ? 'All' : say(f)}</a>)}</nav>
        {queue.data.credentials.length ? queue.data.credentials.map(c => <CredentialCard key={c.id} c={c} back={`${back}&filter=${filter}`} staff />) : <p className="muted">Nothing here.</p>}</div> : null}
      {bizQueue.ok ? <div className="panel" data-testid="business-verification-queue"><h2>Businesses asking to be verified</h2>{bizQueue.data.requests.length ? bizQueue.data.requests.map(r => <RequestCard key={r.id} r={r} back={back} staff owner={false} />) : <p className="muted">Nothing waiting.</p>}</div> : null}
      {more || offset > 0 ? <nav className="chips">{offset > 0 ? <a className="chip" href={`${back}&filter=${filter}&offset=${Math.max(0, offset - 50)}`}>Previous</a> : null}{more ? <a className="chip" href={`${back}&filter=${filter}&offset=${offset + 50}`}>Next</a> : null}</nav> : null}
    </div>
  );
}
