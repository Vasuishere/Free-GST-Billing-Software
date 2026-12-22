import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildVendorInquiryEmail } from '../src/utils/inquiryEmailTemplate.js';
import { handleInquiryEmailRequest, normalizeGmailAppPassword } from '../lib/inquiryEmail.js';
import { handleAuthRequest } from '../lib/appAuth.js';

function mockRes() {
  const headers = {};
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  return {
    statusCode: 200,
    headers,
    body: '',
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(txt) { this.body = txt || ''; resolveDone(this); },
    done,
  };
}

test('normalizeGmailAppPassword strips Google 4x4 App Password spaces', () => {
  assert.equal(normalizeGmailAppPassword('abcd efgh ijkl mnop'), 'abcdefghijklmnop');
  assert.equal(normalizeGmailAppPassword('"qwer tyui opas dfgh"'), 'qwertyuiopasdfgh');
  assert.equal(normalizeGmailAppPassword('plain-secret'), 'plain-secret');
});

test('buildVendorInquiryEmail matches required format and escapes HTML', () => {
  const built = buildVendorInquiryEmail({
    requisitionNumber: '7912346301',
    companyName: 'Go Rapid Solutions <Ltd>',
    gstin: '24CWRPP0050Q1ZZ',
    gstEmail: 'Vaibhav@gorapidsolutions.com',
    billingAddress: 'Plot No. H-3178, Ankleshwar, Gujarat 393002',
    items: [
      {
        itemName: 'Cable Tie Mount',
        itemType: 'Generic',
        quantity: 1500,
        unit: 'nos',
        specifications: 'NYLON CABLE TIES,SZ:150MM X 3.6MM WIDTH. - NOS',
      },
    ],
    shipmentAddress: 'Plot 10, Vapi, Gujarat, 396191',
    senderName: 'Go Rapid Solutions',
    senderPhone: '+91 9601551276',
    senderEmail: 'gorapidsolutions1@gmail.com',
  });

  assert.ok(built.html.includes('Dear Sir/Madam,'));
  assert.ok(built.html.includes('Greetings from Go Rapid Solutions &lt;Ltd&gt;!'));
  assert.ok(!built.html.includes('<Ltd>'));
  assert.ok(built.html.includes('Kindly share your best quotation for the below requirement within 1 business day.'));
  for (const col of ['S.No', 'Product Name', 'Product Specifications', 'Quantity', 'Shipment Address']) {
    assert.ok(built.html.includes(`>${col}<`), `Missing table column ${col}`);
  }
  assert.ok(built.html.includes('GENERIC - CABLE TIE MOUNT'));
  assert.ok(built.html.includes('NYLON CABLE TIES,SZ:150MM X 3.6MM WIDTH. - NOS'));
  assert.ok(built.html.includes('1500'));
  assert.ok(built.html.includes('Plot 10, Vapi, Gujarat, 396191'));
  assert.ok(built.html.includes('Please include the following in your quotation:'));
  assert.ok(built.html.includes('Basic Price, HSN &amp; GST'));
  assert.ok(built.html.includes('Payment Terms : 30 Days'));
  assert.ok(built.html.includes('Price Validity: 30 Days'));
  assert.ok(built.html.includes('Important:'));
  assert.ok(built.html.includes('Please quote GST separately.'));
  assert.ok(built.html.includes('Non-authorized suppliers are requested not to quote.'));
  assert.ok(built.html.includes('Our GST Details:'));
  assert.ok(built.html.includes('GSTIN: 24CWRPP0050Q1ZZ'));
  assert.ok(built.html.includes('Email : Vaibhav@gorapidsolutions.com'));
  assert.ok(built.html.includes('Billing Address: Plot No. H-3178, Ankleshwar, Gujarat 393002'));
  assert.ok(built.html.includes('Looking forward to your best commercial offer.'));
  assert.ok(built.html.includes('Thanks &amp; Regards,'));
  assert.ok(built.html.includes('+91 9601551276'));
  assert.ok(built.html.includes('gorapidsolutions1@gmail.com'));

  // Explicitly empty productSpecs override must be preserved, not replaced with default specs
  const emptySpecBuilt = buildVendorInquiryEmail({
    companyName: 'Go Rapid Solutions',
    items: [{ itemName: 'Cable Tie Mount', quantity: 10, unit: 'nos', productSpecs: '' }],
  });
  assert.ok(!emptySpecBuilt.html.includes('Cable Tie Mount |'));
  assert.equal(emptySpecBuilt.rows[0].productSpecs, '');
});

test('handleInquiryEmailRequest enforces auth and sends formatted email via I_Email and I_Password', async () => {
  const env = {
    AUTH_EMAILS: 'admin@example.com',
    AUTH_PASSWORD: 'admin-password',
    AUTH_SESSION_SECRET: 'test-secret',
    I_Email: 'inquiries@gmail.com',
    I_Password: 'abcd efgh ijkl mnop',
  };

  // Unauthenticated blocked with 401 when auth IS configured
  const unauthRes = mockRes();
  await handleInquiryEmailRequest({ method: 'GET', headers: {} }, unauthRes, { env, disableSupabase: true });
  assert.equal(unauthRes.statusCode, 401);

  // Anonymous request with session.configured === false despite SMTP credentials configured MUST be rejected before sendMail
  let unconfiguredSendCalled = false;
  const unconfiguredRes = mockRes();
  await handleInquiryEmailRequest(
    {
      method: 'POST',
      headers: {},
      body: JSON.stringify({ to: 'vendor@supplier.com', items: [{ itemName: 'Item', quantity: 1, unit: 'pcs' }] }),
    },
    unconfiguredRes,
    {
      env: { I_Email: 'inquiries@gmail.com', I_Password: 'abcd efgh ijkl mnop' },
      disableSupabase: true,
      createTransport() {
        unconfiguredSendCalled = true;
        return { async sendMail() { return { messageId: 'x' }; } };
      },
    },
  );
  assert.equal(unconfiguredRes.statusCode, 401);
  assert.equal(unconfiguredSendCalled, false);

  // Admin login
  const loginRes = mockRes();
  await handleAuthRequest(
    { method: 'POST', headers: {}, body: JSON.stringify({ email: 'admin@example.com', password: 'admin-password' }) },
    loginRes,
    'login',
    { env, disableSupabase: true },
  );
  assert.equal(loginRes.statusCode, 200);
  const cookie = String(loginRes.headers['set-cookie']).split(';')[0];

  // GET status exposes configured + senderEmail, never I_Password
  const getRes = mockRes();
  await handleInquiryEmailRequest({ method: 'GET', headers: { cookie } }, getRes, { env, disableSupabase: true });
  assert.equal(getRes.statusCode, 200);
  assert.ok(!getRes.body.includes('abcdefghijklmnop') && !getRes.body.includes('abcd efgh'));
  assert.deepEqual(JSON.parse(getRes.body), { configured: true, senderEmail: 'inquiries@gmail.com' });

  // POST sends Gmail SMTP payload
  const sentCalls = [];
  const postRes = mockRes();
  await handleInquiryEmailRequest(
    {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({
        to: 'vendor@supplier.com',
        requisitionNumber: '7912346301',
        companyName: 'Go Rapid Solutions',
        shipmentAddress: 'Plot H-3178, Ankleshwar, Gujarat, 393002',
        senderName: 'Jemisha Patel',
        senderPhone: '919106866630',
        items: [
          { itemName: 'Copper Wire 2.5 sqmm', itemType: 'Branded', brandName: 'Polycab', quantity: 100, unit: 'm' },
        ],
      }),
    },
    postRes,
    {
      env,
      disableSupabase: true,
      createTransport(transportCfg) {
        return {
          async sendMail(mail) {
            sentCalls.push({ transportCfg, mail });
            return { messageId: '<msg-1@gmail.com>' };
          },
        };
      },
    },
  );
  assert.equal(postRes.statusCode, 200);
  assert.equal(sentCalls.length, 1);
  assert.equal(sentCalls[0].transportCfg.host, 'smtp.gmail.com');
  assert.equal(sentCalls[0].transportCfg.port, 465);
  assert.equal(sentCalls[0].transportCfg.secure, true);
  assert.equal(sentCalls[0].transportCfg.auth.user, 'inquiries@gmail.com');
  assert.equal(sentCalls[0].transportCfg.auth.pass, 'abcdefghijklmnop');
  assert.equal(sentCalls[0].mail.to, 'vendor@supplier.com');
  assert.ok(sentCalls[0].mail.html.includes('POLYCAB - COPPER WIRE 2.5 SQMM'));
  assert.ok(sentCalls[0].mail.html.includes('Plot H-3178, Ankleshwar, Gujarat, 393002'));

  // Auth error surfaces active email and host without exposing password
  const errRes = mockRes();
  await handleInquiryEmailRequest(
    {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({
        to: 'vendor@supplier.com',
        items: [{ itemName: 'Test Item', quantity: 1, unit: 'pcs' }],
      }),
    },
    errRes,
    {
      env: { ...env, I_Host: 'smtp.custom.com', I_Port: '587' },
      disableSupabase: true,
      createTransport() {
        return {
          async sendMail() {
            const err = new Error('535-5.7.8 Username and Password not accepted');
            err.code = 'EAUTH';
            throw err;
          },
        };
      },
    },
  );
  assert.equal(errRes.statusCode, 502);
  assert.ok(errRes.body.includes('inquiries@gmail.com'));
  assert.ok(errRes.body.includes('smtp.custom.com:587'));
  assert.ok(!errRes.body.includes('abcdefghijklmnop'));

  // Partial success (accepted To, rejected CC) reports partial: true and recipient outcomes
  const partialRes = mockRes();
  await handleInquiryEmailRequest(
    {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({
        to: 'ok@vendor.com',
        cc: 'badcc@vendor.com',
        items: [{ itemName: 'Test Item', quantity: 1, unit: 'pcs' }],
      }),
    },
    partialRes,
    {
      env,
      disableSupabase: true,
      createTransport() {
        return {
          async sendMail() {
            return {
              messageId: '<partial@gmail.com>',
              accepted: ['ok@vendor.com'],
              rejected: ['badcc@vendor.com'],
            };
          },
        };
      },
    },
  );
  assert.equal(partialRes.statusCode, 200);
  const partialBody = JSON.parse(partialRes.body);
  assert.equal(partialBody.partial, true);
  assert.deepEqual(partialBody.accepted, ['ok@vendor.com']);
  assert.deepEqual(partialBody.rejected, ['badcc@vendor.com']);

  // All recipients rejected returns 502 failure
  const allRejectedRes = mockRes();
  await handleInquiryEmailRequest(
    {
      method: 'POST',
      headers: { cookie },
      body: JSON.stringify({
        to: 'bad@vendor.com',
        items: [{ itemName: 'Test Item', quantity: 1, unit: 'pcs' }],
      }),
    },
    allRejectedRes,
    {
      env,
      disableSupabase: true,
      createTransport() {
        return {
          async sendMail() {
            return { messageId: '', accepted: [], rejected: ['bad@vendor.com'] };
          },
        };
      },
    },
  );
  assert.equal(allRejectedRes.statusCode, 502);
  assert.deepEqual(JSON.parse(allRejectedRes.body).rejected, ['bad@vendor.com']);
});
