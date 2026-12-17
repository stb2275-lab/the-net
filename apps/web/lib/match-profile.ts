// RR-87: business size and availability choices, the same words as the member app.
export const SIZE_LABELS: [string, string][] = [['solo', 'Just me'], ['2_10', '2 to 10 people'], ['11_50', '11 to 50 people'], ['51_200', '51 to 200 people'], ['201_plus', '201 or more people']];
export const AVAIL_LABELS: [string, string][] = [['open', 'Taking new work'], ['limited', 'Limited availability'], ['closed', 'Not taking new work right now']];
export const label = (list: [string, string][], v: string | null | undefined) => list.find(([k]) => k === v)?.[1] ?? 'Not given';
// RR-94: who a business serves, the same words as the member app.
export const SCOPE_LABELS: [string, string][] = [['local', 'Local customers'], ['regional', 'Regional customers'], ['national', 'Customers nationwide'], ['international', 'Customers in other countries too']];
