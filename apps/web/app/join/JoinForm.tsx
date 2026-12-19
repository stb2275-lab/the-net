'use client';
import { useState } from 'react';

export function JoinForm({ industries, referrers = [], refSlug, refName }: { industries: { id: number; name: string }[]; referrers?: { id: string; name: string; city: string | null }[]; refSlug?: string; refName?: string }) {
  const [state, setState] = useState<{ busy: boolean; err?: string; done?: boolean }>({ busy: false });
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setState({ busy: true });
    const f = Object.fromEntries(new FormData(e.currentTarget).entries());
    const r = await fetch('/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(f) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setState({ busy: false, err: j.message ?? 'The application could not be sent.' });
    else { setState({ busy: false, done: true }); window.location.assign('/join/pay'); }
  }
  if (state.done) return <p className="ok" role="status">Your application is saved. Next, pay your first dues to finish joining.</p>;
  return (
    <form onSubmit={submit}>
      <div className="grid g2" style={{ gap: 12 }}>
        <div className="field"><label htmlFor="name">Your name</label><input id="name" name="name" autoComplete="name" required maxLength={80} /></div>
        <div className="field"><label htmlFor="business">Business name</label><input id="business" name="business" autoComplete="organization" required maxLength={160} /></div>
        <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required /></div>
        <div className="field"><label htmlFor="city">City</label><input id="city" name="city" required maxLength={80} /></div>
        <div className="field"><label htmlFor="industry">Industry</label>
          <select id="industry" name="industry" required defaultValue=""><option value="" disabled>Choose an industry</option>{industries.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></div>
      </div>
      {refSlug ? <><input type="hidden" name="ref" value={refSlug} /><p className="small">Referred by <b>{refName ?? 'a member'}</b></p></>
        : referrers.length ? <div className="field"><label htmlFor="referrer">Member who referred you, if any</label>
          <select id="referrer" name="referrer" defaultValue=""><option value="">No one referred me</option>{referrers.map(r => <option key={r.id} value={r.id}>{r.name}{r.city ? `, ${r.city}` : ''}</option>)}</select></div> : null}
      <div className="field"><label htmlFor="services">What your business does</label><textarea id="services" name="services" required maxLength={4000} /></div>
      <div className="field"><label htmlFor="password">Create a password</label><input id="password" name="password" type="password" autoComplete="new-password" required minLength={12} /></div>
      <label className="check" style={{ fontWeight: 400, letterSpacing: 0 }}><input type="checkbox" name="attest" required style={{ width: 'auto' }} /> <span>The information above is accurate and I am authorized to apply for this business.</span></label>
      <button className="btn btn-gold btn-block" disabled={state.busy} style={{ marginTop: 12 }}>{state.busy ? 'Sending' : 'Continue to payment'}</button>
      {state.err ? <p className="err" role="alert">{state.err}</p> : null}
    </form>
  );
}
