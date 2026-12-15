import argon2 from 'argon2';
// OWASP Password Storage Cheat Sheet: argon2id, 19 MiB memory, 2 iterations, 1 degree of parallelism as a minimum.
const OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (p: string) => argon2.hash(p, OPTS);
export const verifyPassword = async (hash: string, p: string) => { try { return await argon2.verify(hash, p); } catch { return false; } };
export function passwordProblem(p: string, email: string): string | null {
  if (p.length < 12) return 'password_too_short';
  if (p.length > 256) return 'password_too_long';
  if (p.toLowerCase().includes(email.split('@')[0]!.toLowerCase()) && email.split('@')[0]!.length >= 4) return 'password_contains_email';
  return null;
}
// A real hash of a random value, so a login for an unknown email costs the same time as a real one.
let dummy: Promise<string> | null = null;
export const dummyHash = () => (dummy ??= hashPassword(Math.random().toString(36) + Date.now()));
