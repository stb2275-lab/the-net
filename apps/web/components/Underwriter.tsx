import Link from 'next/link';
import { api } from '@/lib/api';

// RR-197, sponsor plan item 6: the sponsor that underwrites a program this term, named on the program page while the term runs.
export type Underwriter = { program: string; academyCategory: string | null; name: string; slug: string | null; endsOn: string };
const day = (d: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d + 'T12:00:00Z'));

export async function underwriters(program: 'incubator' | 'academy' | 'workforce') {
  const r = await api<{ underwriters: Underwriter[] }>(`/v1/spotlight/sponsors/underwriters?program=${program}`, { auth: false });
  return r.ok ? r.data.underwriters : [];
}

export function UnderwriterLine({ u, what }: { u: Underwriter | undefined; what: string }) {
  if (!u) return null;
  return (
    <p className="small muted" data-testid="program-underwriter" style={{ margin: '6px 0 0' }}>
      {what} is underwritten by {u.slug ? <Link href={`/m/${u.slug}`}>{u.name}</Link> : <b>{u.name}</b>} through {day(u.endsOn)}.
    </p>
  );
}

export async function ProgramUnderwriter({ program, what }: { program: 'incubator' | 'workforce'; what: string }) {
  const list = await underwriters(program);
  return <UnderwriterLine u={list[0]} what={what} />;
}
