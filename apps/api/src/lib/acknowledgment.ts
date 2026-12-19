// Sponsor plan Section 9 item 9 (Steven, 19 December 2026 03:30 UTC): a wording check on sponsor placement text before the office approves
// it. If sponsorship payments go to a 501(c)(3) organization, IRC 513(i) and Treas. Reg. 1.513-4(c)(2)(v) treat a message with qualitative or
// comparative language, price information or other indications of savings or value, an endorsement, or an inducement to purchase, sell or
// use as advertising. This only points at the words; the office decides. It never blocks a placement.
export type WordingFlag = { kind: 'price' | 'comparative' | 'endorsement' | 'inducement'; words: string[] };
const RULES: [WordingFlag['kind'], RegExp][] = [
  ['price', /\$\s?\d[\d,.]*|\b\d{1,3}\s?%|\b(?:percent off|discount(?:ed|s)?|sale|save|savings|free|lowest price|cheap(?:er|est)?|deal|coupon|promo code|per month|\/mo)\b/gi],
  ['comparative', /\b(?:best|better|#\s?1|number one|top[- ]rated|leading|premier|finest|greatest|unbeatable|award[- ]winning|most trusted|world[- ]class|superior|than any)\b/gi],
  ['endorsement', /\b(?:recommended by the net|the net recommends|endorsed by|approved by the net|official (?:provider|partner) of the net|members trust)\b/gi],
  ['inducement', /\b(?:buy now|order now|shop now|call (?:now|today)|act now|sign up today|book (?:now|today)|limited time|hurry|don'?t miss|get yours|visit us today|switch (?:now|today))\b/gi],
];
export function wordingCheck(...texts: (string | null | undefined)[]): WordingFlag[] {
  const text = texts.filter(Boolean).join(' \n ');
  const out: WordingFlag[] = [];
  for (const [kind, re] of RULES) {
    const words = [...new Set([...text.matchAll(re)].map(m => m[0].trim().toLowerCase()))];
    if (words.length) out.push({ kind, words: words.slice(0, 8) });
  }
  return out;
}
