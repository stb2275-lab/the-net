import { api } from '@/lib/api';
import { Act, Btn, Field, Hidden } from '@/components/portal/Kit';

// RR-173 (LP-0024): member page cards, a podcast clip (show, episode, length) and event photos (event name and date). Links only.
type Card = { id: string; kind: string; title: string; url: string; showName: string | null; lengthSeconds: number | null; eventDate: string | null };
type Cards = { podcasts: Card[]; eventPhotos: Card[] };
export const clipLength = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const eventDay = (d: string) => new Date(`${d}T17:00:00Z`).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' });

export async function PageCards({ businessId, name }: { businessId: string; name: string }) {
  const r = await api<Cards>(`/v1/businesses/${businessId}/page-cards`, { auth: false });
  if (!r.ok || (!r.data.podcasts.length && !r.data.eventPhotos.length)) return null;
  return (
    <>
      {r.data.podcasts.length ? <div className="panel" data-testid="podcast-cards"><h2>Podcast clips</h2>
        <p className="small muted">Shows where {name} has been a guest or host.</p>
        {r.data.podcasts.map(c => <div key={c.id} className="row" data-testid="podcast-card"><div><a href={c.url} target="_blank" rel="noopener noreferrer nofollow"><b>{c.title}</b></a>
          <div className="small muted">{c.showName} · {clipLength(c.lengthSeconds ?? 0)}</div></div><a className="btn btn-line" href={c.url} target="_blank" rel="noopener noreferrer nofollow">Listen</a></div>)}
      </div> : null}
      {r.data.eventPhotos.length ? <div className="panel" data-testid="event-photo-cards"><h2>Event photos</h2>
        <div className="grid g2">{r.data.eventPhotos.map(c => <a key={c.id} href={c.url} target="_blank" rel="noopener noreferrer nofollow" data-testid="event-photo-card" style={{ display: 'block' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={c.url} alt={c.title} loading="lazy" referrerPolicy="no-referrer" style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 8 }} />
          <b>{c.title}</b><div className="small muted">{eventDay(c.eventDate!)}</div></a>)}</div>
      </div> : null}
    </>
  );
}

export async function PageCardsForm({ businessId, back }: { businessId: string; back: string }) {
  const r = await api<Cards>(`/v1/businesses/${businessId}/page-cards`);
  const cards = r.ok ? [...r.data.podcasts, ...r.data.eventPhotos] : [];
  const path = `/v1/businesses/${businessId}/page-cards`;
  return (
    <div className="panel">
      <h2 data-testid="page-cards-form">Podcast clips and event photos</h2>
      <p className="small muted">Cards on your member page. Add a link to a podcast clip you were on, or to a photo from an event. Up to six of each.</p>
      {cards.length ? cards.map(c => <div key={c.id} className="row" data-testid="page-card-row"><span><b>{c.title}</b><span className="small muted"> · {c.kind === 'podcast' ? `${c.showName}, ${clipLength(c.lengthSeconds ?? 0)}` : eventDay(c.eventDate!)}</span></span>
        <Act path={`${path}/${c.id}`} method="DELETE" back={back} inline><Btn kind="quiet">Remove</Btn></Act></div>) : <p className="muted">No cards yet.</p>}
      <div className="grid g2">
        <Act path={path} back={back} ok="cardAdded"><h3>Add a podcast clip</h3><Hidden name="kind" value="podcast" />
          <Field label="Episode title" name="title" required /><Field label="Show name" name="showName" required /><Field label="Clip link (https)" name="url" required />
          <div className="grid g2"><Field label="Minutes" name="minutes:n" type="number" min={0} max={600} required /><Field label="Seconds" name="seconds:n" type="number" min={0} max={59} defaultValue={0} /></div>
          <Btn kind="line">Add podcast clip</Btn></Act>
        <Act path={path} back={back} ok="cardAdded"><h3>Add event photos</h3><Hidden name="kind" value="event_photos" />
          <Field label="Event name" name="title" required /><Field label="Photo link (https)" name="url" required /><Field label="Event date" name="eventDate" type="date" required />
          <Btn kind="line">Add event photos</Btn></Act>
      </div>
    </div>
  );
}
