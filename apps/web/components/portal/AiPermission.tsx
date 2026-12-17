import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Tag } from './Kit';

type Consent = { given: boolean; changedAt: string | null; provider: string; providerOn: boolean; text: string };

/** RR-57: the member's permission for the AI assistants, shown with the provider that receives the data. Same rule as both phone apps. */
export async function AiPermission({ back }: { back: string }) {
  const r = await api<Consent>('/v1/agents/consent');
  if (!r.ok) return <ApiNotice error={r} />;
  const c = r.data;
  return (
    <section className="panel" aria-label="AI assistant permission" data-ai-permission={c.given ? 'given' : 'not-given'}>
      <div className="row"><h2 style={{ margin: 0 }}>AI assistant permission</h2><Tag gold={c.given}>{c.given ? 'Given' : 'Not given'}</Tag></div>
      <p>{c.text}</p>
      {c.changedAt ? <p className="small muted">{c.given ? 'Given' : 'Withdrawn'} on {dateParts(c.changedAt).long}.</p> : null}
      {!c.providerOn ? <p className="small muted">The assistants are switched off by the network administrator right now, so nothing is sent either way.</p> : null}
      <Act path="/v1/agents/consent" method="PUT" back={back}>
        <input type="hidden" name="given:b" value={c.given ? 'false' : 'true'} />
        <Btn kind={c.given ? 'line' : 'gold'}>{c.given ? 'Withdraw permission' : `Allow sending to ${c.provider}`}</Btn>
      </Act>
    </section>
  );
}
