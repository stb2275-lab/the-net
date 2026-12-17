'use client';
import { useState } from 'react';

export function LoginForm({ next }: { next: string }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setErr(null);
    const f = new FormData(e.currentTarget);
    const r = await fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: f.get('email'), password: f.get('password') }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.message ?? 'Sign in failed.'); setBusy(false); return; }
    window.location.href = next;
  }
  return (
    <form onSubmit={submit}>
      <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" required /></div>
      <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete="current-password" required /></div>
      <button className="btn btn-gold btn-block" disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</button>
      {err ? <p className="err" role="alert">{err}</p> : null}
      <p className="small muted" style={{ marginTop: 16 }}><a href="/forgot-password">Forgot your password</a> · Not a member yet? <a href="/join">Apply for membership</a></p>
    </form>
  );
}
