import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';

// Opportunity sources for the grant agent, ported from the Grant Agent V4 package (feeds.mjs): the California state grant dataset,
// operator-configured JSON or CSV feeds, the CSV parser used for imports, and the jurisdiction directory.
// Only configured feed URLs are fetched. URLs inside feed rows are never fetched.
export const FUNDING_TYPES = ['Federal grant', 'State grant', 'County grant', 'Municipal grant', 'Tribal grant', 'Territorial grant', 'Private foundation', 'Corporate grant',
  'Community foundation', 'International grant', 'Research grant', 'Challenge or prize', 'Cooperative agreement', 'Other financial assistance'];
export type FeedDef = { id: string; name: string; fundingType: string; format: 'csv' | 'json'; url: string; source: string; itemsPath?: string | null;
  fields: Record<string, string>; include?: { field: string; values: string[] } | null; tokenEnv?: string | null; builtIn?: boolean };
export const CALIFORNIA: FeedDef = { id: 'ca-state', name: 'California Grants Portal', fundingType: 'State grant', format: 'csv', builtIn: true,
  url: 'https://publish.data.ca.gov/dataset/e1b1c799-cdd4-4219-af6d-93b79747fffb/resource/111c8c88-21f6-453c-ae2c-b4785a0624f5/download/california-grants-portal-data.csv',
  source: 'https://publish.data.ca.gov/dataset/california-grants-portal',
  fields: { id: 'PortalID', number: 'GrantID', title: 'Title', issuer: 'AgencyDept', status: 'Status', updated: 'LastUpdated', sourceUrl: 'GrantURL', description: 'Description', purpose: 'Purpose',
    eligibility: 'ApplicantType', eligibilityNotes: 'ApplicantTypeNotes', geography: 'Geography', category: 'Categories', openDate: 'OpenDate', closeDate: 'ApplicationDeadline' },
  include: { field: 'Type', values: ['grant', 'grants'] } };
export const JURISDICTIONS: [string, string][] = [['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'],
  ['DE', 'Delaware'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'],
  ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'],
  ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'],
  ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'],
  ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'], ['DC', 'District of Columbia'], ['AS', 'American Samoa'],
  ['GU', 'Guam'], ['MP', 'Northern Mariana Islands'], ['PR', 'Puerto Rico'], ['VI', 'U.S. Virgin Islands']];
export const RESEARCH_DIRECTORIES = [
  { name: 'State and territorial government directory', category: 'State / territorial', url: 'https://www.usa.gov/state-governments', notes: 'All 50 states, DC and inhabited U.S. territories; select jurisdiction and locate its official grant office.' },
  { name: 'Local government directory', category: 'County / municipal', url: 'https://www.usa.gov/local-governments', notes: 'Locate county, municipal and local program offices by state.' },
  { name: 'Federal and non-federal grant programs', category: 'Foundation / corporate / community / international', url: 'https://www.grants.gov/learn-grants/grant-programs', notes: 'Research external funders, including philanthropic directories; access and licensing vary.' },
  { name: 'California official grant dataset', category: 'State', url: CALIFORNIA.source, notes: 'Live adapter retrieves published grant records; loans are excluded.' }];

const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const text = (x: unknown, n = 20000) => (typeof x === 'number' || typeof x === 'string') ? String(x).trim().slice(0, n) : '';
export const validURL = (x: string) => { try { const u = new URL(x); return u.protocol === 'https:' && !u.username && !u.password && !u.port && !!u.hostname && !isIP(u.hostname) && !u.hostname.endsWith('.') && u.hostname.includes('.'); } catch { return false; } };
export function publicIPv4(ip: string) {
  if (isIP(ip) !== 4) return false; const [a, b, c] = ip.split('.').map(Number) as [number, number, number, number];
  return ![0, 10, 127].includes(a) && a < 224 && !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) && !(a === 172 && b >= 16 && b <= 31)
    && !(a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) && !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) && !(a === 203 && b === 0 && c === 113);
}
// DNS rebinding resistance: resolve once, refuse special-use addresses, pin the chosen public address; TLS still checks the host name.
export async function fetchFeed(f: FeedDef): Promise<string> {
  if (!validURL(f.url)) throw new Error('Feed URL not permitted');
  const u = new URL(f.url); const addresses = await lookup(u.hostname, { all: true, family: 4 });
  if (!addresses.length || addresses.some(x => !publicIPv4(x.address))) throw new Error('Feed must resolve only to public IPv4 addresses');
  const token = f.tokenEnv ? process.env[f.tokenEnv] : ''; if (f.tokenEnv && !token) throw new Error('Feed credential is not configured');
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (proxy) {
    // Behind an outbound proxy the proxy resolves the host; the address check above still ran.
    const r = await fetch(f.url, { headers: { Accept: f.format === 'csv' ? 'text/csv' : 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, signal: AbortSignal.timeout(30000) });
    if (r.status !== 200) throw new Error('Feed HTTP status ' + r.status);
    const body = await r.text(); if (body.length > 20 * 1024 * 1024) throw new Error('Feed response exceeds 20 MB'); return body;
  }
  return await new Promise((resolve, reject) => {
    let total = 0; const parts: Buffer[] = []; const first = addresses[0]!;
    const req = request(u, { method: 'GET', agent: false, lookup: ((_h: string, opts: any, cb: any) => opts?.all ? cb(null, [first]) : cb(null, first.address, 4)) as any,
      headers: { Accept: f.format === 'csv' ? 'text/csv' : 'application/json', 'Accept-Encoding': 'identity', ...(token ? { Authorization: 'Bearer ' + token } : {}) } }, res => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('Feed HTTP status ' + res.statusCode)); return; }
      res.on('data', (c: Buffer) => { total += c.length; if (total > 20 * 1024 * 1024) { req.destroy(new Error('Feed response exceeds 20 MB')); return; } parts.push(c); });
      res.on('error', reject); res.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    });
    const timer = setTimeout(() => req.destroy(new Error('Feed deadline exceeded')), 30000); req.on('close', () => clearTimeout(timer)); req.on('error', reject); req.end();
  });
}
export function parseCSV(raw: string, maxRows = 10000): Record<string, string>[] {
  if (typeof raw !== 'string' || raw.length > 20 * 1024 * 1024) throw new Error('CSV exceeds the size limit');
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false, closed = false;
  const field = () => { row.push(cell); cell = ''; closed = false; };
  const line = () => { field(); if (row.some(x => x.trim())) rows.push(row); row = []; if (rows.length > maxRows + 1) throw new Error(`CSV exceeds ${maxRows.toLocaleString('en-US')} rows`); };
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (quoted) { if (c === '"' && raw[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') { quoted = false; closed = true; } else cell += c; }
    else if (c === ',') field();
    else if (c === '\n' || c === '\r') { if (c === '\r' && raw[i + 1] === '\n') i++; line(); }
    else if (c === '"' && !cell && !closed) quoted = true;
    else if (c === '"' || closed) throw new Error('Malformed CSV');
    else cell += c;
    if (cell.length > 500000 || row.length > 200) throw new Error('CSV field or column limit exceeded');
  }
  if (quoted) throw new Error('Unclosed CSV field'); if (row.length || cell || closed) line();
  if (!rows.length) throw new Error('CSV header missing');
  const header = rows.shift()!.map(x => x.trim().replace(/^\uFEFF/, ''));
  if (new Set(header).size !== header.length) throw new Error('Duplicate CSV headings');
  return rows.map(r => { if (r.length !== header.length) throw new Error('CSV row column mismatch'); return Object.fromEntries(header.map((k, i) => [k, r[i]!])); });
}
const pathValue = (o: any, path: string | undefined) => String(path || '').split('.').reduce((v: any, k) => v && Object.hasOwn(v, k) ? v[k] : undefined, o);
export type Lead = { externalId: string; title: string; issuer: string; number: string; status: string; fundingType: string; category: string; eligibility: string; geography: string;
  openDate: string; closeDate: string; url: string; minAward: string; maxAward: string; description: string; fingerprint: string };
export function normalizeFeed(f: Pick<FeedDef, 'format' | 'itemsPath' | 'fields' | 'include' | 'fundingType'>, raw: string | unknown[]) {
  let rows: any;
  if (f.format === 'csv') rows = parseCSV(String(raw)); else { const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; rows = f.itemsPath ? pathValue(parsed, f.itemsPath) : parsed; }
  if (!Array.isArray(rows) || rows.length > 10000) throw new Error('Feed must expose an array of up to 10,000 records');
  const seen = new Set<string>(); const results: Lead[] = []; let excluded = 0, invalid = 0;
  for (const r of rows) {
    if (!r || typeof r !== 'object') { invalid++; continue; }
    const get = (k: string) => text(pathValue(r, f.fields[k]));
    if (f.include && !f.include.values.map(v => String(v).toLowerCase()).includes(text(pathValue(r, f.include.field)).toLowerCase())) { excluded++; continue; }
    const externalId = get('id'), url = get('sourceUrl'), title = get('title'), issuer = get('issuer'), status = get('status');
    if (!externalId || externalId.length > 160 || !title || !issuer || !status || !validURL(url)) { invalid++; continue; }
    if (seen.has(externalId)) throw new Error('Duplicate source record identifier: ' + externalId); seen.add(externalId);
    const base = { externalId, title: title.slice(0, 300), issuer: issuer.slice(0, 300), number: get('number').slice(0, 120), status: status.slice(0, 60), fundingType: f.fundingType,
      category: get('category').slice(0, 500), eligibility: [get('eligibility'), get('eligibilityNotes'), get('geography')].filter(Boolean).join('\n').slice(0, 5000),
      geography: get('geography').slice(0, 500), openDate: get('openDate').slice(0, 40), closeDate: get('closeDate').slice(0, 40), url, minAward: get('minAward').slice(0, 60),
      maxAward: get('maxAward').slice(0, 60), description: [get('purpose'), get('description')].filter(Boolean).join('\n').slice(0, 50000) };
    results.push({ ...base, fingerprint: hash(base) });
  }
  if (rows.length && invalid === rows.length) throw new Error('Feed mapping produced no valid records');
  return { results, excluded, invalid, sourceRows: rows.length };
}
export const isOpenLead = (r: { status: string }) => /^(active|open|posted|forecasted|upcoming|accepting applications|rolling|continuous)$/i.test(r.status.trim());
export function searchLeads<T extends { status: string; title: string; description: string; category: string; eligibility: string }>(results: T[], keyword: string) {
  const terms = String(keyword || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
  return results.filter(isOpenLead).map(r => ({ r, score: terms.filter(t => [r.title, r.description, r.category, r.eligibility].join(' ').toLowerCase().includes(t)).length }))
    .filter(x => !terms.length || x.score).sort((a, b) => b.score - a.score || a.r.title.localeCompare(b.r.title)).map(x => x.r);
}
// The mapping for a CSV import of saved opportunities: the plain headings below, or the California dataset headings when those are present.
export const IMPORT_FIELDS: Record<string, string> = { id: 'id', title: 'title', issuer: 'issuer', number: 'number', status: 'status', sourceUrl: 'url', category: 'category',
  eligibility: 'eligibility', geography: 'geography', openDate: 'open_date', closeDate: 'close_date', minAward: 'min_award', maxAward: 'max_award', description: 'description' };
