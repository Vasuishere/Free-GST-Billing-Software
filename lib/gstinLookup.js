/* global process */
// Server-only GSTIN verification helper using gstinapi.in REST API.
// NEVER import this file in browser/client-side code.

export const GSTIN_FORMAT_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const BASE_URL = 'https://www.gstinapi.in';
const MAX_ATTEMPTS = 3;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const ipHits = new Map();

export function getClientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : String(fwd || '').split(',')[0];
  return (first || req?.ip || req?.socket?.remoteAddress || 'unknown').trim();
}

export function checkGstinRateLimit(req, { limit = RATE_MAX_REQUESTS, windowMs = RATE_WINDOW_MS } = {}) {
  const now = Date.now();
  const key = getClientIp(req);
  if (ipHits.size > 1000) {
    for (const [k, entry] of ipHits) {
      if (now >= entry.resetAt) ipHits.delete(k);
    }
  }
  const cur = ipHits.get(key);
  if (!cur || now >= cur.resetAt) {
    ipHits.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  cur.count += 1;
  if (cur.count > limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

const STATUS_MESSAGES = {
  400: 'Invalid GSTIN format. Check the 15-character GSTIN and try again.',
  401: 'GSTIN verification API key is missing or invalid on the server.',
  402: 'GSTIN verification service is out of credits. Please top up your gstinapi.in balance.',
  403: 'GSTIN verification account is deactivated.',
  404: 'This GSTIN is not registered in the GST database.',
  429: 'Too many GSTIN verification requests. Please wait a moment and try again.',
  502: 'The GST provider is temporarily unavailable. Please try again shortly.',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function normalizeGstin(raw) {
  return String(raw ?? '').trim().toUpperCase();
}

export function formatAddressFromDetails(addressDetails, fallbackAddress = '') {
  if (addressDetails && typeof addressDetails === 'object') {
    const parts = [
      addressDetails.building_number,
      addressDetails.building_name,
      addressDetails.floor,
      addressDetails.street,
      addressDetails.locality,
      addressDetails.landmark,
      addressDetails.district,
      addressDetails.city,
    ]
      .map((p) => String(p ?? '').trim())
      .filter(Boolean);
    // Deduplicate consecutive or identical fragments (common in GST records).
    const unique = [];
    for (const part of parts) {
      if (!unique.some((u) => u.toLowerCase() === part.toLowerCase())) unique.push(part);
    }
    if (unique.length) return unique.join(', ');
  }
  return String(fallbackAddress || '').trim();
}

export async function lookupGstin(rawGstin, { apiKey = process.env.GSTINAPI_KEY } = {}) {
  const gstin = normalizeGstin(rawGstin);
  if (!GSTIN_FORMAT_RE.test(gstin)) {
    return {
      status: 400,
      body: { success: false, error: STATUS_MESSAGES[400] },
    };
  }
  if (!apiKey) {
    return {
      status: 500,
      body: {
        success: false,
        error: 'GSTINAPI_KEY is not configured on the server. Add GSTINAPI_KEY to .env (local) or Vercel Environment Variables.',
      },
    };
  }

  const endpoint = `${BASE_URL}/v1/gstin/${encodeURIComponent(gstin)}?include=profile`;
  let lastStatus = 502;
  let lastError = STATUS_MESSAGES[502];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });
    } catch (err) {
      lastStatus = 502;
      lastError = err?.message || STATUS_MESSAGES[502];
      if (attempt < MAX_ATTEMPTS) {
        await sleep(300 * 2 ** (attempt - 1));
        continue;
      }
      break;
    }

    let payload = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }

    if (res.status === 200 && payload?.success && payload?.data) {
      const credits = payload.credits_remaining;
      console.log(`[gstinapi] Verified ${gstin} (${payload.response_ms ?? '?'}ms) — credits_remaining: ${credits ?? 'unknown'}`);
      const d = payload.data;
      const ad = d.address_details || null;
      const formattedAddress = formatAddressFromDetails(ad, d.address);
      const city = String(ad?.city || ad?.district || d.city || '').trim();
      const pincode = String(ad?.pincode || d.pincode || '').trim();
      return {
        status: 200,
        body: {
          success: true,
          gstin: payload.gstin || gstin,
          credits_remaining: credits,
          response_ms: payload.response_ms,
          profile_complete: Boolean(payload.profile_complete),
          data: {
            ...d,
            formatted_address: formattedAddress,
            resolved_city: city,
            resolved_pincode: pincode,
          },
        },
      };
    }

    lastStatus = res.status;
    lastError = STATUS_MESSAGES[res.status] || payload?.error || `GSTIN lookup failed (HTTP ${res.status}).`;

    // Retry ONLY on 429 (rate limit) and 502 (temporary provider outage).
    if ((res.status === 429 || res.status === 502) && attempt < MAX_ATTEMPTS) {
      await sleep(300 * 2 ** (attempt - 1));
      continue;
    }

    return {
      status: res.status || 502,
      body: { success: false, error: lastError },
    };
  }

  return {
    status: lastStatus,
    body: { success: false, error: lastError },
  };
}
