// Scheduling for a rehearsal only. This does not authorize real text delivery.
export const memberTextZone='America/Chicago';
export function memberTextWindowOpen(at:Date):boolean {
 const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:memberTextZone,hourCycle:'h23',hour:'numeric'}).format(at));
 return hour>=8&&hour<20;
}
