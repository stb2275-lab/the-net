const p=process.argv[2]; const r=require(`/tmp/audit/crawl-${p}.json`);
let n=0; const outs=new Set(), cons={};
for(const x of r){ if(x.error){console.log('ERR',x.url,x.error);continue;}
 if(x.status>=400 || x.flags.length) console.log(x.status,x.url,'->',x.final!==x.url?x.final:'', '|',x.h1.slice(0,50),'|',x.flags.join(' ;; '));
 x.outbound.forEach(o=>outs.add(o+'  @'+x.url.split('?')[0]));
 x.console.forEach(c=>{cons[c]=cons[c]||[];cons[c].push(x.url)});
}
console.log('--- OUTBOUND'); [...outs].slice(0,60).forEach(o=>console.log(o));
console.log('--- CONSOLE'); for(const [c,u] of Object.entries(cons)) console.log(u.length,'x',c.slice(0,160),'e.g.',u[0]);
