import fs from 'node:fs'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8')
const route=read('apps/api/src/routes/v1/spotlight.ts')
stripTypeScriptTypes(route)
const z={string:()=>({regex:r=>({transform:f=>x=>r.test(x)?f(x):null})})}
const month=Function('z',route.match(/const month = .*;/)[0]+'return month')(z)
assert.equal(month('2027-03'),'2027-03-01')
assert.equal(month('2027-03-01'),'2027-03-01')
for(const v of ['2027-00','2027-13','2027-02-03'])assert.equal(month(v),null)
const body=read('apps/web/app/api/health/route.ts').replace(/^import .*$/m,'').replace('export async','async')
for(const [mock,expected] of [[async()=>({ok:true}),200],[async()=>({ok:false}),503],[async()=>{throw Error()},503]]){
 const get=Function('NextResponse','fetch',body+';return GET')({json:(_,opts)=>opts},mock)
 assert.equal((await get()).status,expected)
}
assert(read('apps/web/app/page.tsx').includes('<SpotlightList home'))
assert(read('apps/web/app/spotlight/page.tsx').includes('<SpotlightList />'))
assert(read('apps/web/app/portal/admin/page.tsx').includes('name="interviewId"'))
console.log('Passed month normalization, simulated health responses and page wiring checks')
