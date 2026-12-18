'use client';
import { useState } from 'react';

// RR-169 (audit E-09): the invite form shows only the field that matches the Invite choice. Members I choose uses a search box that
// adds members as removable name chips instead of a multi-select list.
export function InviteAudience({ audiences, industries, people }: { audiences: [string, string][]; industries: [string, string][]; people: [string, string][] }) {
  const [aud, setAud] = useState('');
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<[string, string][]>([]);
  const matches = q.trim().length < 2 ? [] : people.filter(([v, l]) => l.toLowerCase().includes(q.trim().toLowerCase()) && !chosen.some(c => c[0] === v)).slice(0, 8);
  const add = (p: [string, string]) => { setChosen([...chosen, p]); setQ(''); };
  return (
    <>
      <label className="fld"><span>Invite</span>
        <select name="audience" required value={aud} onChange={e => setAud(e.target.value)}>
          <option value="">Choose</option>{audiences.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      {aud === 'city' ? <label className="fld"><span>City</span><input name="city" required maxLength={80} /></label> : null}
      {aud === 'industry' ? <label className="fld"><span>Industry</span><select name="industryId:n" required defaultValue=""><option value="">Choose</option>{industries.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label> : null}
      {aud === 'selected' ? (
        <div className="fld" data-testid="member-chips"><span>Members</span>
          <p className="small muted" style={{ margin: '2px 0 6px' }}>Type a name or business and press Add.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={q} onChange={e => setQ(e.target.value)} aria-label="Find a member" list="invite-people"
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (matches[0]) add(matches[0]); } }} />
            <button type="button" className="btn btn-line" onClick={() => { if (matches[0]) add(matches[0]); }}>Add</button>
          </div>
          {matches.length ? <div className="small" style={{ marginTop: 4 }}>{matches.map(m => <button key={m[0]} type="button" className="chip" data-testid="chip-match" onClick={() => add(m)} style={{ marginRight: 6 }}>{m[1]}</button>)}</div> : null}
          <div style={{ marginTop: 8 }}>{chosen.map(([v, l]) => (
            <span key={v} className="chip" data-testid="chosen-chip" style={{ marginRight: 6 }}>{l} <button type="button" aria-label={`Remove ${l}`} onClick={() => setChosen(chosen.filter(c => c[0] !== v))} style={{ border: 0, background: 'none', cursor: 'pointer' }}>×</button>
              <input type="hidden" name="userIds:a" value={v} /></span>))}</div>
        </div>) : null}
    </>
  );
}
