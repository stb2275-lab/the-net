import Link from 'next/link';
import { api } from '@/lib/api';

type Story = {id:string; month:string; headline:string; story:string; videoUrl:string|null; business:{name:string;slug:string}};
export async function SpotlightList({home=false}:{home?:boolean}) {
  const response=await api<{features:Story[]}>('/v1/spotlight/features?limit='+(home?1:60),{auth:false});
  const current=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',month:'2-digit',year:'numeric'}).format(new Date());
  const rows=response.ok?response.data.features.filter(x=>!home||x.month.slice(0,7)===current):[];
  if(home&&!rows.length)return null;
  return <section className="section"><div className="wrap">
    {home&&<h2>Spotlight of the Month</h2>}
    {!response.ok?<p>Spotlights are temporarily unavailable.</p>:!rows.length?<p>No published stories yet.</p>:rows.map(x=>
      <article className="panel" key={x.id}>
        <div className="eyebrow">{x.month.slice(0,7)} · {x.business.name}</div>
        <h2>{x.headline}</h2>
        <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{home?x.story.slice(0,280)+(x.story.length>280?'…':''):x.story}</p>
        <div className="actions"><Link className="btn" href={'/m/'+encodeURIComponent(x.business.slug)}>Meet {x.business.name}</Link>
        <Link className="btn" href={'/like-this?kind=spotlight&id='+x.id}>Find me someone like this</Link>
        {home?<Link className="btn" href="/spotlight">Read all stories</Link>:x.videoUrl?.startsWith('https://')&&<a href={x.videoUrl}>Watch the interview</a>}</div>
      </article>)}
  </div></section>;
}
