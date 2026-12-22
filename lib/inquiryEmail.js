/* global process, Buffer */
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { parseDotEnv, resolveAuthSessionAsync } from './appAuth.js';
import { buildVendorInquiryEmail } from '../src/utils/inquiryEmailTemplate.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function stripQuotes(val) {
  const s = String(val ?? '').trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1);
  }
  return s;
}

function readLocalDotEnv(envFilePath) {
  try {
    const file = envFilePath || path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(file)) return {};
    return parseDotEnv(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export function normalizeGmailAppPassword(raw) {
  const stripped = stripQuotes(raw).trim();
  if (!stripped) return '';
  // Google displays 16-character App Passwords in four space-separated groups.
  if (/^[a-z0-9]{4}(\s+[a-z0-9]{4}){3}$/i.test(stripped)) {
    return stripped.replace(/\s+/g, '');
  }
  return stripped;
}

export function readInquiryGmailConfig({ env = null, envFilePath = null } = {}) {
  const fileEnv = env || process.env.VERCEL ? {} : readLocalDotEnv(envFilePath);
  const src = env || process.env;
  const email = stripQuotes(fileEnv.I_Email ?? src.I_Email ?? '').trim();
  const password = normalizeGmailAppPassword(fileEnv.I_Password ?? src.I_Password ?? '');
  const host = stripQuotes(fileEnv.I_Host ?? src.I_Host ?? '').trim() || 'smtp.gmail.com';
  const rawPort = Number(stripQuotes(fileEnv.I_Port ?? src.I_Port ?? '').trim());
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 465;
  const rawSecure = stripQuotes(fileEnv.I_Secure ?? src.I_Secure ?? '').trim().toLowerCase();
  const secure = rawSecure ? rawSecure === 'true' || rawSecure === '1' : port === 465;
  return {
    email,
    password,
    host,
    port,
    secure,
    configured: Boolean(email && password),
  };
}

function parseRecipients(raw) {
  const seen = new Set();
  const valid = [];
  for (const part of String(raw || '').split(',')) {
    const addr = part.trim();
    if (!addr) continue;
    if (!EMAIL_RE.test(addr)) {
      throw new Error(`Invalid email address: ${addr}`);
    }
    const lower = addr.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      valid.push(addr);
    }
  }
  if (valid.length > 10) {
    throw new Error('At most 10 recipient email addresses can be sent at once.');
  }
  return valid;
}

async function readJsonBody(req) {
  if (req?.body && typeof req.body === 'object') return req.body;
  if (typeof req?.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 256 * 1024) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function sendJson(res, status, body, headers = {}) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  }
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(status).json(body);
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
  return undefined;
}

export async function handleInquiryEmailRequest(req, res, opts = {}) {
  let session;
  try {
    session = await resolveAuthSessionAsync(req, opts);
  } catch (err) {
    return sendJson(res, 503, { success: false, error: err?.message || 'Authentication check failed.' });
  }
  if (!session.configured || !session.authenticated) {
    return sendJson(res, 401, {
      success: false,
      authenticated: false,
      error: session.configured
        ? 'Authentication required.'
        : 'Authentication must be configured before using inquiry email.',
    });
  }
  if (session.role === 'user' && !(Array.isArray(session.permissions) && session.permissions.includes('inquiries'))) {
    return sendJson(res, 403, { success: false, error: 'You do not have permission to send inquiry emails.' });
  }

  const method = String(req?.method || 'GET').toUpperCase();
  const gmail = readInquiryGmailConfig(opts);

  if (method === 'GET') {
    return sendJson(res, 200, {
      configured: gmail.configured,
      senderEmail: gmail.email || '',
    });
  }

  if (method !== 'POST') {
    return sendJson(res, 405, { success: false, error: 'Method not allowed' }, { Allow: 'GET, POST' });
  }

  if (!gmail.configured) {
    return sendJson(res, 503, {
      success: false,
      error: 'Gmail inquiry credentials are not configured. Set I_Email and I_Password in .env (local) or Vercel Environment Variables.',
    });
  }

  let body = {};
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { success: false, error: err?.message || 'Invalid request payload.' });
  }

  let toList = [];
  let ccList = [];
  try {
    toList = parseRecipients(body?.to);
    if (body?.cc) ccList = parseRecipients(body.cc);
  } catch (err) {
    return sendJson(res, 400, { success: false, error: err?.message || 'Invalid recipient email.' });
  }
  if (toList.length === 0) {
    return sendJson(res, 400, { success: false, error: 'Vendor email address is required.' });
  }

  const items = Array.isArray(body?.items) ? body.items : [];
  if (items.length === 0) {
    return sendJson(res, 400, { success: false, error: 'Select at least one inquiry item.' });
  }

  const built = buildVendorInquiryEmail({
    requisitionNumber: body?.requisitionNumber,
    companyName: body?.companyName,
    gstin: body?.gstin,
    gstEmail: body?.gstEmail,
    billingAddress: body?.billingAddress,
    items,
    shipmentAddress: body?.shipmentAddress,
    senderName: body?.senderName,
    senderPhone: body?.senderPhone,
    senderEmail: body?.senderEmail || gmail.email,
    subject: body?.subject,
  });

  const createTransport = opts?.createTransport || ((cfg) => nodemailer.createTransport(cfg));
  const transporter = createTransport({
    host: gmail.host,
    port: gmail.port,
    secure: gmail.secure,
    auth: {
      user: gmail.email,
      pass: gmail.password,
    },
  });

  const fromLabel = String(body?.companyName || '').trim();
  const from = fromLabel ? `"${fromLabel.replace(/"/g, '')}" <${gmail.email}>` : gmail.email;

  try {
    const info = await transporter.sendMail({
      from,
      to: toList.join(', '),
      ...(ccList.length ? { cc: ccList.join(', ') } : {}),
      ...(body?.senderEmail && EMAIL_RE.test(String(body.senderEmail).trim()) ? { replyTo: String(body.senderEmail).trim() } : {}),
      subject: built.subject,
      text: built.text,
      html: built.html,
    });
    const rejected = Array.isArray(info?.rejected)
      ? info.rejected.map((addr) => String(addr || '').trim()).filter(Boolean)
      : [];
    const accepted = Array.isArray(info?.accepted)
      ? info.accepted.map((addr) => String(addr || '').trim()).filter(Boolean)
      : (rejected.length === 0 ? [...toList, ...ccList] : []);
    if (rejected.length > 0 && accepted.length === 0) {
      return sendJson(res, 502, {
        success: false,
        partial: false,
        accepted,
        rejected,
        messageId: info?.messageId || '',
        senderEmail: gmail.email,
        to: toList,
        cc: ccList,
        error: `SMTP rejected all recipients: ${rejected.join(', ')}`,
      });
    }
    const partial = rejected.length > 0 && accepted.length > 0;
    return sendJson(res, 200, {
      success: true,
      partial,
      accepted,
      rejected,
      messageId: info?.messageId || '',
      senderEmail: gmail.email,
      to: toList,
      cc: ccList,
    });
  } catch (err) {
    const rawMsg = String(err?.message || 'Failed to send email.');
    const isAuthErr = err?.code === 'EAUTH' || /535|Username and Password not accepted|Application-specific password/i.test(rawMsg);
    return sendJson(res, 502, {
      success: false,
      error: isAuthErr
        ? `SMTP rejected credentials for ${gmail.email} (${gmail.host}:${gmail.port}). Check I_Email and I_Password (16-character Google App Password for Gmail/Google Workspace) in .env locally or Vercel Environment Variables and redeploy.`
        : `Could not send email: ${rawMsg}`,
    });
  }
}
