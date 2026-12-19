import { createHmac } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const API='http://localhost:4000'; const B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret){let bits=0,val=0;const out=[];for(const ch of secret.replace(/=+$/,'').toUpperCase()){val=(val<<5)|B32.indexOf(ch);bits+=5;if(bits>=8){out.push((val>>>(bits-8))&255);bits-=8;}}
const c=Buffer.alloc(8);c.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const h=createHmac('sha1',Buffer.from(out)).update(c).digest();const o=h[h.length-1]&15;
return String((((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3])%1e6).padStart(6,'0');}
const creds=JSON.parse(readFileSync('/tmp/audit/creds.json','utf8'));const base={'x-thenet-association':'the-net','content-type':'application/json'};
const out={};
for(const k of ['admin','roofer','cpa','caterer','realtor','agency','sponsor','unpaid','bareAccount']){const c=creds[k];
 const r=await (await fetch(API+'/v1/auth/login',{method:'POST',headers:base,body:JSON.stringify({email:c.email,password:c.password,client:'mobile'})})).json();
 if(!r.token){console.log(k,r);continue;}
 if(c.totpSecret){const m=await fetch(API+'/v1/auth/mfa/verify',{method:'POST',headers:{...base,authorization:'Bearer '+r.token},body:JSON.stringify({code:totp(c.totpSecret)})});console.log(k,'mfa',m.status);}
 out[k]=r.token;}
writeFileSync('/tmp/audit/tokens.json',JSON.stringify(out));console.log(Object.keys(out));
