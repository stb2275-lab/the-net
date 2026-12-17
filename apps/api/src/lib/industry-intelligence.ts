import type { Tx } from '../db.js';

// EI-19 industry intelligence for administrators. Totals by industry from THE NET's own records, read through app.industry_intelligence.
export const IND_METHOD = 'Industry is each business\'s primary industry. Revenue is what members reported, added up as entered, counted under the industry of the business that reported it; it is information only. Contracts and collected payments are not tracked. Referrals are counted by the industry of the sending and the receiving business. Event participation counts confirmed registrations by people active in a member business. Government contract and grant awards are those members recorded as awarded. Retention compares member businesses in membership at the start of the period with those whose membership ended during it. Dates use Central time.';

export async function industryIntelligence(t: Tx, range: { period: string; label: string; from: string; to: string }) {
  const d = (await t.query('select app.industry_intelligence($1,$2) d', [range.from, range.to])).rows[0].d;
  const name = new Map<number, string>(d.industries.map((i: any) => [i.id, i.name]));
  const industries = d.industries.map((i: any) => ({ ...i,
    averageTransactionCents: i.revenueReports ? Math.round(i.revenueCents / i.revenueReports) : null,
    growthRate: i.atStart ? Math.round((i.joined / i.atStart) * 1000) / 10 : null,
    retentionRate: i.atStart ? Math.round(((i.atStart - i.ended) / i.atStart) * 1000) / 10 : null }));
  const total = (k: string) => industries.reduce((n: number, i: any) => n + Number(i[k] ?? 0), 0);
  const totals = { active: total('active') + d.unassigned.active, joined: total('joined'), ended: total('ended'), atStart: total('atStart'), revenueCents: total('revenueCents'), revenueReports: total('revenueReports'),
    referrals: d.referralPairs.reduce((n: number, p: any) => n + p.n, 0), pipelineOpen: total('pipelineOpen'), pipelineCents: total('pipelineCents'), eventRegistrations: total('eventRegistrations'),
    govAwards: total('govAwards'), govAwardCents: total('govAwardCents'), grantAwards: total('grantAwards'), grantAwardCents: total('grantAwardCents'), unassignedActive: d.unassigned.active };
  const label = (id: number) => name.get(id) ?? 'Industry not given';
  const referralPairs = d.referralPairs.map((p: any) => ({ from: label(p.from), to: label(p.to), referrals: p.n }));
  // Collaboration: pairs of different industries ranked by referrals plus revenue reports exchanged in the period.
  const pair = new Map<string, { a: string; b: string; referrals: number; revenueReports: number; revenueCents: number }>();
  const key = (x: number, y: number) => [x, y].sort((m, n) => m - n).join('-');
  for (const p of d.referralPairs) if (p.from !== p.to) { const k = key(p.from, p.to); const v = pair.get(k) ?? { a: label(Math.min(p.from, p.to)), b: label(Math.max(p.from, p.to)), referrals: 0, revenueReports: 0, revenueCents: 0 }; v.referrals += p.n; pair.set(k, v); }
  for (const p of d.revenuePairs) if (p.from !== p.to) { const k = key(p.from, p.to); const v = pair.get(k) ?? { a: label(Math.min(p.from, p.to)), b: label(Math.max(p.from, p.to)), referrals: 0, revenueReports: 0, revenueCents: 0 }; v.revenueReports += p.n; v.revenueCents += Number(p.amountCents); pair.set(k, v); }
  const collaboration = [...pair.values()].sort((x, y) => (y.referrals + y.revenueReports) - (x.referrals + x.revenueReports) || y.revenueCents - x.revenueCents).slice(0, 10);
  const underrepresented = industries.filter((i: any) => i.active <= 2).sort((x: any, y: any) => x.active - y.active || y.referralsIn - x.referralsIn || x.name.localeCompare(y.name))
    .map((i: any) => ({ name: i.name, active: i.active, referralsIn: i.referralsIn }));
  const recommendations: { kind: 'industry' | 'geographic'; text: string; evidence: string }[] = [];
  for (const u of underrepresented.filter((i: any) => i.referralsIn > 0).slice(0, 3))
    recommendations.push({ kind: 'industry', text: `Invite more ${u.name} businesses`, evidence: `${u.active} active member ${u.active === 1 ? 'business' : 'businesses'}; members sent ${u.referralsIn} referrals into this industry in the period` });
  for (const u of underrepresented.filter((i: any) => i.active === 0 && i.referralsIn === 0).slice(0, Math.max(0, 3 - recommendations.length)))
    recommendations.push({ kind: 'industry', text: `Invite the first ${u.name} business`, evidence: 'No active member business in this industry' });
  const cities = d.cities.filter((c: any) => c.city !== 'City not given');
  for (const c of cities.slice(0, 2)) recommendations.push({ kind: 'geographic', text: `Hold member events in ${c.city}${c.region ? ', ' + c.region : ''}`, evidence: `${c.active} active member businesses there, the most in the network` });
  for (const c of cities.filter((x: any) => x.active === 1).slice(0, 3)) recommendations.push({ kind: 'geographic', text: `Grow membership in ${c.city}${c.region ? ', ' + c.region : ''}`, evidence: 'One active member business there' });
  return { period: range, totals, industries, referralPairs, collaboration, underrepresented, cities: d.cities, recommendations,
    notTracked: ['Confirmed contracts by industry', 'Collected revenue by industry'], method: IND_METHOD };
}
