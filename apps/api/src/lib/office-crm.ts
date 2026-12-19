export const officeStages=['all','submitted','under_review','approved','rejected','withdrawn','approved_unpaid','active','past_due','grace','suspended','canceled','expired','sponsor_only'] as const;
export const officeRenewals=['all','not_enrolled','complimentary','cancel_pending','unpaid','not_scheduled','overdue','due_soon','current','suspended','canceled','expired'] as const;
export const officeTaskStates=['open','done','cancelled'] as const;
export type OfficeTaskState=typeof officeTaskStates[number];
export function calendarDate(value:string):boolean {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'2200-12-31')return false;
 const time=new Date(value+'T00:00:00Z');
 return Number.isFinite(time.valueOf())&&time.toISOString().slice(0,10)===value;
}
export function taskChange(current:OfficeTaskState,currentRevision:number,next:OfficeTaskState,expected:number):'noop'|'change'|'stale' {
 if(current===next)return 'noop';
 if(currentRevision!==expected)return 'stale';
 return 'change';
}
export function officeSearch(value:string):string { return '%'+value.replace(/[\\%_]/g,x=>'\\'+x)+'%'; }
