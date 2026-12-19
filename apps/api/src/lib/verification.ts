import {z} from 'zod';
import type {Tx} from '../db.js';
export const CREDENTIAL_KINDS=['Business license','Contractor license','Professional license','General liability insurance','Workers compensation insurance','Bond','Certification','Company registration','Representative identity'] as const;
export const REVIEW_METHODS=['issuer_lookup','issuer_confirmation','document_review','identity_sighting'] as const;
export const identityKind='Representative identity';
export const dateOnly=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>{const d=new Date(x+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===x},'Enter a valid calendar date.');
export const officialUrl=z.string().max(500).refine(v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!!u.hostname&&!u.hash}catch{return false}},'Use a secure issuer lookup address without credentials or fragment.');
export const credentialInput=z.object({businessId:z.string().uuid(),kind:z.enum(CREDENTIAL_KINDS),issuer:z.string().trim().min(2).max(160),jurisdiction:z.string().trim().min(2).max(160),scope:z.string().trim().min(2).max(500),number:z.string().trim().min(2).max(80).optional(),expiresOn:dateOnly.optional(),verifyUrl:officialUrl.optional(),evidenceMediaId:z.string().uuid().optional(),showOnProfile:z.boolean().default(false)}).superRefine((v,c)=>{
 if(v.kind===identityKind&&(v.number||v.verifyUrl||v.evidenceMediaId||v.showOnProfile))c.addIssue({code:'custom',message:'Representative identity uses private human sighting only. Do not submit personal ID numbers, images or links.',path:['kind']});
});
export const credentialReview=z.object({decision:z.enum(['verified','rejected','revoked']),note:z.string().trim().min(10).max(1000),method:z.enum(REVIEW_METHODS).optional(),validUntil:dateOnly.optional()});
export function reviewProblem(kind:string,status:string,decision:string,method:string|undefined,currentDay:string,expires:string|null,until:string|undefined){
 if(!((status==='submitted'&&['verified','rejected'].includes(decision))||(status==='verified'&&decision==='revoked')))return 'not_pending';
 if(decision!=='verified')return null;
 if(!method||kind===identityKind&&method!=='identity_sighting'||kind!==identityKind&&method==='identity_sighting')return 'verification_method_required';
 if(expires&&expires<currentDay)return 'expired';
 if(until&&(until<currentDay||expires&&until>expires))return 'invalid_verification_period';
 if(until){const limit=new Date(currentDay+'T00:00:00Z');limit.setUTCDate(limit.getUTCDate()+365);if(until>limit.toISOString().slice(0,10))return 'invalid_verification_period'}
 return null;
}
export type PublicCredential={id:string;kind:string;issuer:string;jurisdiction:string|null;scope:string|null;expiresOn:string|null;validUntil:string;reviewedAt:string};
export async function publicCredentialBadges(t:Tx,businessId:string):Promise<PublicCredential[]>{
 const rows=(await t.query("select id,kind,issuer,jurisdiction,scope,to_char(expires_on,'YYYY-MM-DD') expires,to_char(valid_until,'YYYY-MM-DD') valid,reviewed_at from app.public_credential_badges($1)",[businessId])).rows;
 return rows.map(c=>({id:c.id,kind:c.kind,issuer:c.issuer,jurisdiction:c.jurisdiction,scope:c.scope,expiresOn:c.expires,validUntil:c.valid,reviewedAt:c.reviewed_at}));
}
