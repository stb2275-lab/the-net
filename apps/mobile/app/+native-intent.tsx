import { parseLink, routeFor } from '../src/lib/links';

// A website link or QR code that opens the app (universal link or thenet://) goes to the matching screen, using the same
// map as the in-app scanner and notifications. A path the map does not know is left as it is.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const raw = /^[a-z][a-z0-9+.-]*:/i.test(path) ? path : `https://thenetdfw.com${path.startsWith('/') ? '' : '/'}${path}`;
    const target = parseLink(raw);
    return target ? routeFor(target) : path;
  } catch { return path; }
}
