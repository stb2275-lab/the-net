// Shapes and helpers shared by the CRM screens.
export type Contact = { id: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null; title: string | null; companyName: string | null; doNotContact: boolean; tags: string[] };
export type Task = { id: string; title: string; dueAt: string | null; status: 'open' | 'done' | 'canceled'; contactId?: string | null };
export const contactName = (c: Pick<Contact, 'firstName' | 'lastName' | 'email'>) => [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || '';
