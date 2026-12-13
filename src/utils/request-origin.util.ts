import { Request } from 'express';

export function hasSameOrigin(req: Request): boolean {
  const origin = req.get('origin');
  const requestHost = req.get('host');
  if (!requestHost) return false;
  const expectedOrigin = `${req.protocol}://${requestHost}`;
  try {
    if (origin) return new URL(origin).origin === new URL(expectedOrigin).origin;
    const referer = req.get('referer');
    if (referer) return new URL(referer).origin === new URL(expectedOrigin).origin;
    return req.get('sec-fetch-site') === 'same-origin';
  } catch {
    return false;
  }
}
