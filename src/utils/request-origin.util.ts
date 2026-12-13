import { Request } from 'express';

export function hasSameOrigin(req: Request): boolean {
  const origin = req.get('origin');
  const requestHosts = [...new Set([req.get('host'), req.hostname].filter((host): host is string => Boolean(host)))];
  if (!requestHosts.length) return false;

  const matchesRequest = (value: string): boolean => {
    try {
      const candidate = new URL(value);
      if (!['http:', 'https:'].includes(candidate.protocol)) return false;
      if (process.env.NODE_ENV === 'production' && candidate.protocol !== 'https:') return false;
      return requestHosts.some((host) => {
        const expected = new URL(`${candidate.protocol}//${host}`);
        return candidate.host.toLowerCase() === expected.host.toLowerCase();
      });
    } catch {
      return false;
    }
  };

  if (origin) return matchesRequest(origin);
  const referer = req.get('referer');
  if (referer) return matchesRequest(referer);
  return req.get('sec-fetch-site') === 'same-origin';
}
