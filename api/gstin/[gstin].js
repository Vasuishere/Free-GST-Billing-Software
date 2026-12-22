// Vercel Serverless Function: GET /api/gstin/:gstin
// Proxies GSTIN lookup to gstinapi.in using server-side GSTINAPI_KEY.
import { checkGstinRateLimit, lookupGstin } from '../../lib/gstinLookup.js';
import { requireAuthSession } from '../../lib/appAuth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  if (!(await requireAuthSession(req, res))) return undefined;
  const limit = checkGstinRateLimit(req);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    return res.status(429).json({ success: false, error: 'Too many GSTIN verification requests. Please wait a moment and try again.' });
  }
  const gstin = req.query?.gstin;
  const result = await lookupGstin(gstin);
  return res.status(result.status).json(result.body);
}
