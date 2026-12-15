import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { money } from '@/lib/format';
import { EI_SRC, EI_CLASS, EI_LIFE, EI_VER, nm } from '@/lib/econ';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, Tabs } from '@/components/portal/Kit';

export default async function Impact({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams; const tab = sp.tab ?? 'transactions';
  const { biz } = await portalContext('/portal/impact');
  if (!biz) return (<><Title>Business impact</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Business impact is reported by member businesses.</Empty></>);
  const back = `/portal/impact?tab=${tab}`;
  return (
    <>
      <Title sub="Report the business THE NET helped generate. The other business can confirm it. Records are private to your business.">Business impact</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/impact" current={tab} tabs={[['transactions', 'Transactions'], ['report', 'Report business generated'], ['confirmations', 'Confirmation requests']]} />
      {tab === 'transactions' && <Transactions bizId={biz.id} back={back} />}
      {tab === 'report' && <Report bizId={biz.id} />}
      {tab === 'confirmations' && <Confirmations bizId={biz.id} back={back} />}
    </>
  );
}
async function Transactions({ bizId, back }: { bizId: string; back: string }) {
  const r = await api<{ transactions: any[] }>(`/v1/economic/transactions?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  if (!r.data.transactions.length) return <div className="panel"><p className="muted">Not available. No business reported yet.</p></div>;
  return (<div className="panel">{r.data.transactions.map(t => (
    <div key={t.id} className="row" style={{ alignItems: 'flex-start' }}>
      <div style={{ flex: 1 }}><b>{t.number}</b> · {t.counterparty?.name ?? 'Counterparty not named'} <Tag gold>{EI_VER[t.verification] ?? t.verification}</Tag> <Tag>{nm(EI_LIFE, t.lifecycle)}</Tag>
        <div className="small muted">{String(t.occurredOn).slice(0, 10)} · {nm(EI_CLASS, t.class)} · source {nm(EI_SRC, t.source)} · contract {money(t.contractCents)} · collected {t.collectedCents == null ? 'Not available' : money(t.collectedCents)}</div>
        <p className="small">{t.description}</p></div>
      <div style={{ minWidth: 260 }}>
        <Act path={`/v1/economic/transactions/${t.id}/payments`} back={back}>
          <div className="grid g2"><Pick label="Record" name="kind" options={[['payment', 'Payment received'], ['refund', 'Refund']]} required /><Field label="Amount in dollars" name="amountCents:c" type="number" step="0.01" min={0} required /></div>
          <Field label="Date paid" name="paidOn" type="date" required /><Btn kind="line">Record</Btn></Act>
        {t.counterparty?.businessId && t.verification !== 'confirmed' ? <Act path={`/v1/economic/transactions/${t.id}/request-confirmation`} back={back}><Btn kind="quiet">Ask them to confirm</Btn></Act> : null}
      </div>
    </div>))}</div>);
}
async function Report({ bizId }: { bizId: string }) {
  const dir = await directory(bizId);
  return (
    <Act path="/v1/economic/transactions" back="/portal/impact?tab=report" next="/portal/impact?tab=transactions" className="panel">
      <h2>Report business generated</h2>
      <input type="hidden" name="businessId" value={bizId} />
      <div className="grid g2"><Pick label="Member business involved" name="counterpartyBusinessId" options={dir} /><Field label="Or the customer’s name if not a member" name="counterpartyName" /></div>
      <div className="grid g3"><Pick label="Where it came from" name="source" options={EI_SRC} required /><Pick label="Type" name="class" options={EI_CLASS} required /><Pick label="Stage" name="lifecycle" options={EI_LIFE} required defaultValue="contract" /></div>
      <Field label="What the work was" name="description" type="textarea" required rows={3} />
      <div className="grid g3"><Field label="Date" name="occurredOn" type="date" required /><Field label="Contract value in dollars" name="contractCents:c" type="number" step="0.01" min={0} /><Field label="Invoiced in dollars" name="invoicedCents:c" type="number" step="0.01" min={0} /></div>
      <Pick label="How it may be used" name="disclosure" options={[['agg', 'Count it in network totals only'], ['recog', 'Count it and allow recognition'], ['excl', 'Keep it out of network totals']]} required defaultValue="agg" />
      <p className="small muted">Record money received after saving, from the Transactions tab. Nothing is counted as revenue until a payment is recorded.</p>
      <Btn>Save report</Btn>
    </Act>
  );
}
async function Confirmations({ bizId, back }: { bizId: string; back: string }) {
  const r = await api<{ requests: any[] }>(`/v1/economic/confirmations?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  return (<div className="panel"><h2>Requests from other members</h2>{r.data.requests.length ? r.data.requests.map(c => (
    <div key={c.id} className="row" style={{ alignItems: 'flex-start' }}><div style={{ flex: 1 }}><b>{c.reporter}</b> reported {c.number} <Tag gold>{c.status}</Tag>
      <div className="small muted">{String(c.occurredOn).slice(0, 10)} · {nm(EI_CLASS, c.class)} · contract {money(c.contractCents)} · collected {money(c.collectedCents)}</div><p className="small">{c.description}</p></div>
      {c.status === 'pending' ? <Act path={`/v1/economic/confirmations/${c.id}/respond`} back={back}>
        <Pick label="Your answer" name="action" options={[['confirm', 'Confirm'], ['correct', 'Confirm with a different amount'], ['dispute', 'Dispute'], ['decline', 'Decline'], ['info', 'Ask for more information']]} required />
        <Field label="Correct amount in dollars" name="amountCents:c" type="number" step="0.01" min={0} /><Field label="Note" name="note" /><Btn kind="line">Send answer</Btn></Act> : null}
    </div>)) : <p className="muted">No confirmation requests.</p>}</div>);
}
