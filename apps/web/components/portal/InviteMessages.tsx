'use client';
import { useState } from 'react';

// RR-129 (S25-0393): the member's invitation messages, ready to edit. Email and Text open the member's own email or messages app with the
// words filled in; Copy puts the words on the clipboard for a social post or anywhere else. THE NET sends nothing.
type M = { email: { subject: string; body: string }; text: string; social: string; textLimit: number; note: string };
export function InviteMessages({ m }: { m: M }) {
  const [subject, setSubject] = useState(m.email.subject); const [body, setBody] = useState(m.email.body);
  const [text, setText] = useState(m.text); const [social, setSocial] = useState(m.social); const [note, setNote] = useState('');
  const copy = async (s: string, what: string) => { try { await navigator.clipboard.writeText(s); setNote(`${what} copied.`); } catch { setNote('Copying is blocked in this browser. Select the words and copy them.'); } };
  const mailto = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const sms = `sms:?&body=${encodeURIComponent(text)}`;
  return (
    <div className="panel" data-testid="invite-messages"><h2>Invitation messages</h2>
      <p className="small muted">{m.note} Edit the words before you send them.</p>
      <div className="grid g3">
        <div data-testid="invite-email"><h3>Email</h3>
          <label className="fld"><span>Subject</span><input value={subject} onChange={e => setSubject(e.target.value)} maxLength={150} /></label>
          <label className="fld"><span>Message</span><textarea value={body} onChange={e => setBody(e.target.value)} rows={9} maxLength={4000} /></label>
          <div className="btns"><a className="btn btn-gold" href={mailto} data-testid="invite-email-open">Open in my email</a><button type="button" className="btn btn-line" onClick={() => copy(`${subject}\n\n${body}`, 'Email')}>Copy</button></div></div>
        <div data-testid="invite-text"><h3>Text message</h3>
          <label className="fld"><span>Message</span><textarea value={text} onChange={e => setText(e.target.value.slice(0, m.textLimit))} rows={6} maxLength={m.textLimit} /></label>
          <p className="small muted" data-testid="invite-text-count">{text.length} of {m.textLimit} characters</p>
          <div className="btns"><a className="btn btn-gold" href={sms} data-testid="invite-text-open">Open in my messages</a><button type="button" className="btn btn-line" onClick={() => copy(text, 'Text message')}>Copy</button></div></div>
        <div data-testid="invite-social"><h3>Social media post</h3>
          <label className="fld"><span>Post</span><textarea value={social} onChange={e => setSocial(e.target.value)} rows={6} maxLength={1000} /></label>
          <div className="btns"><button type="button" className="btn btn-gold" onClick={() => copy(social, 'Post')} data-testid="invite-social-copy">Copy post</button></div></div>
      </div>
      {note ? <p className="small" role="status" data-testid="invite-note">{note}</p> : null}
    </div>
  );
}
