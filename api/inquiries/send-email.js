// Vercel Serverless Function: GET / POST /api/inquiries/send-email
import { handleInquiryEmailRequest } from '../../lib/inquiryEmail.js';

export default async function handler(req, res) {
  return handleInquiryEmailRequest(req, res);
}
