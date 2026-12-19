'use client';
import { useState } from 'react';

/** Member sign up in the home page hero, so a visitor can apply the moment the page opens. Sends to the same application endpoint as /join. */
export function HeroJoin({ industries, referrers = [] }: { industries: { id: number; name: string }[]; referrers?: { id: string; name: string; city: string | null }[] }) {
  const [step, setStep] = useState(1);
  const [first, setFirst] = useState<Record<string, string>>({});
  const [state, setState] = useState<{ busy: boolean; err?: string; done?: boolean }>({ busy: false });
  function next(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFirst(Object.fromEntries([...new FormData(e.currentTarget).entries()].map(([k, v]) => [k, String(v)])));
    setStep(2);
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setState({ busy: true });
    const f = { ...first, ...Object.fromEntries(new FormData(e.currentTarget).entries()) };
    const r = await fetch('/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setState({ busy: false, err: j.message ?? 'The application could not be sent.' });
    else { setState({ busy: false, done: true }); window.location.assign('/join/pay'); }
  }
  return (
    <aside className="hero-join" aria-labelledby="hero-join-title">
      <div className="eyebrow">Member sign up</div>
      <h2 id="hero-join-title">Become a member</h2>
      {state.done ? <p className="ok" role="status">Your application is saved. Next, pay your first dues to finish joining.</p>
        : step === 1 ? (
          <form onSubmit={next}>
            <div className="field"><label htmlFor="hj-name">Your name</label><input id="hj-name" name="name" autoComplete="name" required maxLength={80} defaultValue={first.name} /></div>
            <div className="field"><label htmlFor="hj-business">Business name</label><input id="hj-business" name="business" autoComplete="organization" required maxLength={160} defaultValue={first.business} /></div>
            <div className="field"><label htmlFor="hj-email">Email</label><input id="hj-email" name="email" type="email" autoComplete="email" required defaultValue={first.email} /></div>
            <button className="btn btn-gold btn-block">Start my application</button>
            <p className="small hero-join-note">Step 1 of 2. Membership is paid: your card is taken in step 2.</p>
          </form>
        ) : (
          <form onSubmit={submit}>
            <div className="field"><label htmlFor="hj-city">City</label><input id="hj-city" name="city" required maxLength={80} /></div>
            <div className="field"><label htmlFor="hj-industry">Industry</label>
              <select id="hj-industry" name="industry" required defaultValue=""><option value="" disabled>Choose an industry</option>{industries.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></div>
            {referrers.length ? <div className="field"><label htmlFor="hj-referrer">Member who referred you, if any</label>
              <select id="hj-referrer" name="referrer" defaultValue=""><option value="">No one referred me</option>{referrers.map(r => <option key={r.id} value={r.id}>{r.name}{r.city ? `, ${r.city}` : ''}</option>)}</select></div> : null}
            <div className="field"><label htmlFor="hj-services">What your business does</label><textarea id="hj-services" name="services" required maxLength={4000} rows={3} /></div>
            <div className="field"><label htmlFor="hj-password">Create a password</label><input id="hj-password" name="password" type="password" autoComplete="new-password" required minLength={12} /></div>
            <label className="check" style={{ fontWeight: 400, letterSpacing: 0 }}><input type="checkbox" name="attest" required style={{ width: 'auto' }} /> <span>The information above is accurate and I am authorized to apply for this business.</span></label>
            <button className="btn btn-gold btn-block" disabled={state.busy} style={{ marginTop: 12 }}>{state.busy ? 'Sending' : 'Continue to payment'}</button>
            <button type="button" className="btn btn-line btn-block" style={{ marginTop: 8 }} onClick={() => setStep(1)}>Back</button>
            {state.err ? <p className="err" role="alert">{state.err}</p> : null}
            <p className="small hero-join-note">Step 2 of 2.</p>
          </form>
        )}
    </aside>
  );
}
