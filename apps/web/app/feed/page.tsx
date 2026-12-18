import { permanentRedirect } from 'next/navigation';

// RR-157 (S25-0202): the public posts page is THE NET Social at /social. Older /feed links, with their search, tag and paging, land there.
export default async function Feed({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const k of ['q', 'tag', 'before']) { const v = sp[k]; if (typeof v === 'string' && v) qs.set(k, v); }
  permanentRedirect(qs.size ? `/social?${qs}` : '/social');
}
