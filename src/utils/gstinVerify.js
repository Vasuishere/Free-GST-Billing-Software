// Shared client-side helper to verify an Indian GSTIN via /api/gstin/:gstin
// and return normalized auto-fill fields for Clients, Vendors, and Invoices.
import { decodeGstin } from '../utils.js';

export const GSTIN_FORMAT_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function normalizeGstinInput(raw) {
  return String(raw ?? '').trim().toUpperCase();
}

export function isCheckableIndianGstin(raw) {
  const gstin = normalizeGstinInput(raw);
  if (!GSTIN_FORMAT_RE.test(gstin)) return false;
  const decoded = decodeGstin(gstin);
  return !!decoded?.checksumOk;
}

export async function verifyGstinRemote(rawGstin) {
  const gstin = normalizeGstinInput(rawGstin);
  if (!GSTIN_FORMAT_RE.test(gstin)) {
    return { ok: false, gstin, message: 'Enter a valid 15-character GSTIN first.' };
  }
  const decoded = decodeGstin(gstin);
  if (decoded && !decoded.checksumOk) {
    return { ok: false, gstin, message: 'This GSTIN fails its own checksum — check for a typo.' };
  }
  try {
    const res = await fetch(`/api/gstin/${encodeURIComponent(gstin)}`);
    let payload = null;
    try { payload = await res.json(); } catch { payload = null; }
    if (!res.ok || !payload?.success || !payload?.data) {
      return {
        ok: false,
        gstin,
        message: payload?.error || `Verification failed (HTTP ${res.status}).`,
      };
    }
    const d = payload.data;
    const status = d.status || 'Verified';
    const taxpayerType = d.taxpayer_type || '';
    const message = status === 'Active'
      ? `Verified · ${status}${taxpayerType ? ` (${taxpayerType})` : ''}`
      : `GSTIN status: ${status || 'Unknown'}${taxpayerType ? ` (${taxpayerType})` : ''}`;
    return {
      ok: true,
      gstin,
      status,
      taxpayerType,
      message,
      fields: {
        gstin,
        name: d.trade_name || d.legal_name || '',
        legalName: d.legal_name || '',
        address: d.formatted_address || d.address || '',
        city: d.resolved_city || d.city || '',
        pin: d.resolved_pincode || d.pincode || '',
        state: decoded?.state || '',
        pan: decoded?.pan || '',
      },
    };
  } catch {
    return {
      ok: false,
      gstin,
      transient: true,
      message: 'Could not reach the GSTIN verification server.',
    };
  }
}
