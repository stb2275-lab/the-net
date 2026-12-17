import { Act, Field } from '@/components/portal/Kit';

// RR-86: a question to a member business from its storytelling page, a Spotlight page or a QR scan. It becomes a lead in the business's CRM.
export function AskBusiness({ name, back, done, slug, featureId, via, err }: { name: string; back: string; done: string; slug?: string; featureId?: string; via?: 'qr'; err?: string }) {
  return (
    <div className="panel" data-testid="ask-business">
      <h2>Ask {name} a question</h2>
      {err ? <div className="flash bad" role="alert">{err}</div> : null}
      <Act path="/v1/pages/inquiries" back={back} next={done} bools={['consent']}>
        {slug ? <input type="hidden" name="slug" value={slug} /> : null}
        {featureId ? <input type="hidden" name="featureId" value={featureId} /> : null}
        {via ? <input type="hidden" name="via" value={via} /> : null}
        <Field label="Your name" name="name" required />
        <Field label="Your email address" name="email" type="email" required />
        <Field label="Your question" name="message" type="textarea" rows={4} required />
        <label className="small chk"><input type="checkbox" name="consent:b" required /> I agree that this business may contact me about this question. This is not consent to marketing messages.</label>
        <button className="btn btn-gold" type="submit">Send my question</button>
      </Act>
    </div>
  );
}

export function AskSent({ name }: { name: string }) {
  return <div className="flash ok" role="status" data-testid="ask-sent">Your question was sent to {name}. They may contact you about this question only.</div>;
}
