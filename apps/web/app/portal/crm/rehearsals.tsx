import { api } from '@/lib/api';
import { Act, Btn, Field, Pick, Tag } from '@/components/portal/Kit';
import { ApiNotice } from '@/components/Bits';

// V30 port (0051): an owner or manager previews an email or text campaign against the contacts who said yes, then records it as a rehearsal.
// Recorded messages are held for good. THE NET sends no live email or text from here.
type Rehearsal = { id: string; name: string; channel: string; subject: string | null; body: string; matched: number; eligible: number; excluded: Record<string, number>; status: string; held: number; sent: number; createdAt: string };
type Contact = { id: string; firstName: string | null; lastName: string | null; companyName: string | null; emailOk: boolean; smsOk: boolean; doNotContact: boolean };
const REASON: Record<string, string> = { inactive_contact: 'Contact archived or merged', permission_missing: 'No permission for this channel', invalid_destination: 'No valid address or phone',
  suppressed: 'Unsubscribed or blocked', timezone_required: 'Time zone missing for texting', no_text_window: 'No allowed texting time', duplicate_destination: 'Same address twice' };
const STATUS: Record<string, string> = { preview: 'Preview', recorded: 'Recorded and held', cancelled: 'Canceled' };

export async function CampaignRehearsals({ bizId, campaigns }: { bizId: string; campaigns: { id: string; name: string }[] }) {
  const base = `/v1/crm/${bizId}`, back = '/portal/crm?tab=marketing';
  const [history, contacts] = await Promise.all([api<{ rehearsals: Rehearsal[] }>(`${base}/marketing/rehearsals`), api<{ contacts: Contact[] }>(`${base}/contacts?limit=100`)]);
  if (!history.ok) return history.status === 403 ? null : <ApiNotice error={history} />;
  return (
    <section className="panel" data-testid="campaign-rehearsals"><h2>Email and text campaigns <Tag gold>Rehearsal only</Tag></h2>
      <p className="small muted">See exactly who a campaign would reach before anything goes out. Contacts without permission for the channel, without a valid address, unsubscribed, or without a time zone for texting are left out. A recorded rehearsal holds each message for good; no live email or text is sent. Up to 250 contacts each time.</p>
      <Act path={`${base}/marketing/rehearsals`} back={back}>
        <div className="grid g2"><Field label="Name for this campaign" name="name" required /><Pick label="Channel" name="channel" required options={[['email', 'Email'], ['sms', 'Text message']]} />
          <Pick label="Message language" name="locale" required options={[['en', 'English'], ['es', 'Spanish']]} /><Pick label="Tracking campaign it belongs to, optional" name="campaignId" options={campaigns.map(c => [c.id, c.name] as [string, string])} />
          <Pick label="Who it goes to" name="segment.kind" required options={[['all', 'All active contacts'], ['tag', 'Contacts with a tag'], ['selected', 'Contacts I pick below']]} /><Field label="Tag, when sending to a tag" name="segment.tag" /></div>
        <details><summary>Pick contacts (the 100 most recently updated)</summary>{contacts.ok ? contacts.data.contacts.map(c => <label className="small check" key={c.id} style={{ display: 'block' }}><input type="checkbox" name="segment.contactIds:a" value={c.id} /> {[c.firstName, c.lastName].filter(Boolean).join(' ') || c.companyName || 'Unnamed contact'} · {c.doNotContact ? 'Do not contact' : [c.emailOk ? 'Email allowed' : null, c.smsOk ? 'Texts allowed' : null].filter(Boolean).join(', ') || 'No permission yet'}</label>) : <ApiNotice error={contacts} />}</details>
        <Field label="Subject, for email" name="subject" /><Field label="Message, 480 characters at most for a text" name="body" type="textarea" rows={5} required /><Btn>Preview who it reaches</Btn>
      </Act>
      <h3>Past rehearsals</h3>{!history.data.rehearsals.length ? <p className="muted">No rehearsals yet.</p> : null}
      {history.data.rehearsals.map(r => (
        <article className="panel" key={r.id} data-testid="rehearsal"><div className="row"><h3 style={{ margin: 0 }}>{r.name}</h3><Tag gold={r.status === 'recorded'}>{STATUS[r.status] ?? r.status}</Tag></div>
          <p className="small muted">{r.channel === 'sms' ? 'Text' : 'Email'} · {r.matched} matched · {r.eligible} can receive it · {r.held} held · 0 sent</p>{r.subject ? <b>{r.subject}</b> : null}<p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.body}</p>
          {Object.entries(r.excluded).map(([reason, n]) => <div className="small" key={reason}>{REASON[reason] ?? reason.replace(/_/g, ' ')}: {n}</div>)}
          {r.status === 'preview' ? <div className="btns">{r.eligible > 0 ? <Act path={`${base}/marketing/rehearsals/${r.id}/record`} back={back} inline><Btn>Record and hold</Btn></Act> : null}
            <Act path={`${base}/marketing/rehearsals/${r.id}/cancel`} back={back} inline><Btn kind="line">Cancel preview</Btn></Act></div> : null}
        </article>))}
    </section>
  );
}
