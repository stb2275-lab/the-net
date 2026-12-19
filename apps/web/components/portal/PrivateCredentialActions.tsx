'use client';
import {useState} from 'react';
export function PrivateCredentialActions({id,number,evidence}:{id:string;number:boolean;evidence:boolean}){
 const [full,setFull]=useState<string|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function read(kind:'number'|'evidence'){
  setBusy(true);setError('');
  try{const r=await fetch('/api/credentials/'+id+'/'+kind,{cache:'no-store',credentials:'same-origin'});const b=await r.json();if(!r.ok)throw new Error(b.message??'The private file is not available.');if(kind==='number')setFull(b.number??'No number on file');else{const u=new URL(b.url);if(u.protocol!=='https:'&&!(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)))throw new Error('That file address is not safe to open.');window.location.assign(u.toString())}}catch(e){setError(e instanceof Error?e.message:'The private file could not be opened.')}finally{setBusy(false)}
 }
 return <div>{number&&<button type="button" className="btn btn-quiet" disabled={busy} onClick={()=>full?setFull(null):void read('number')}>{full?'Hide number':'Show full number'}</button>}{full&&<p>{full}</p>}{evidence&&<button type="button" className="btn btn-line" disabled={busy} onClick={()=>void read('evidence')}>Open private evidence</button>}{error&&<p role="alert">{error}</p>}</div>
}
