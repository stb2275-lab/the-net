export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message?: string, readonly detail?: unknown) { super(message ?? code); }
}
export const bad = (code: string, msg?: string, detail?: unknown) => new ApiError(400, code, msg, detail);
export const unauthorized = (code = 'unauthenticated') => new ApiError(401, code, 'Sign in to continue.');
export const forbidden = (code = 'forbidden', msg = 'You do not have permission to do that.') => new ApiError(403, code, msg);
export const notFound = (what = 'record') => new ApiError(404, 'not_found', `That ${what} was not found.`);
export const conflict = (code: string, msg?: string) => new ApiError(409, code, msg);
