const r=require(process.argv[2]); const seen=new Set();
for(const x of r){ if(x.skipped) continue; const k=x.url.split("?")[0]+"|"+x.label; if(seen.has(k))continue; seen.add(k);
 const bad=x.http.length||x.console.length||x.notFound; const silent=!x.changedUrl && !x.newText && !x.alerts.length;
 const err=(x.after||'').includes('err=');
 if(!(bad||silent||err)) continue;
 console.log((bad?"!! ":silent?"?? ":"EE ")+x.url+" ["+x.label+"] -> "+(x.changedUrl?decodeURIComponent(x.after).slice(0,150)+" ":"")+"| new:"+x.newText.slice(0,100)+(bad?" | HTTP:"+x.http.join(",")+" CON:"+x.console.join(";").slice(0,120):"")); }
