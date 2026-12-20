// Vercel Serverless Function: /api/auth/session, /api/auth/login, /api/auth/logout
import { handleAuthRequest } from '../../lib/appAuth.js';

export default async function handler(req, res) {
  return handleAuthRequest(req, res, req.query?.action);
}
