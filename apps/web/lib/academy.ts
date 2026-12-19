// Academy categories, in the order shown on the website and in the portal (RR-179 adds Personal credit and five for educators and helping professions).
export const ACADEMY_CATS: [string, string][] = [['starting', 'Starting a business'], ['funding', 'Business funding education'], ['credit', 'Business credit'], ['personal_credit', 'Personal credit'],
  ['govcon', 'Government contracting'], ['grants', 'Grant writing'], ['sales_marketing', 'Sales and marketing'], ['ai', 'Artificial intelligence'], ['social', 'Social media growth'],
  ['real_estate', 'Real estate'], ['construction', 'Construction'], ['leadership', 'Leadership'], ['compliance', 'Business compliance'], ['accounting', 'Accounting and financial literacy'],
  ['operations', 'Business operations'], ['personal_finance', 'Personal finance and investing basics'], ['education', 'Teaching and education'], ['personal_development', 'Personal development'],
  ['coaching', 'Business coaching and mentoring'], ['wellbeing', 'Personal and family wellbeing']];
export const catName = (k: string) => ACADEMY_CATS.find(c => c[0] === k)?.[1] ?? k;
export const EDUCATION_ONLY = 'Education only. Not legal, tax, investment, lending, credit repair or counseling advice.';
