import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearRbacCache, loadRbacUsers } from '../lib/rbacUsers.js';

test('Supabase secret keys are sent only as apikey, while legacy keys remain bearer tokens', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    requests.push(options);
    return {
      ok: true,
      status: 200,
      json: async () => [{ id: '00000000-0000-0000-0000-000000000001' }],
    };
  };

  const loadWithKey = async (key) => {
    clearRbacCache();
    requests.length = 0;
    await loadRbacUsers({
      env: {
        NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: key,
      },
    }, { force: true });
    return requests.map(({ headers }) => headers);
  };

  try {
    const secretHeaders = await loadWithKey('sb_secret_test-key');
    assert.equal(secretHeaders.length, 2);
    for (const headers of secretHeaders) {
      assert.equal(headers.apikey, 'sb_secret_test-key');
      assert.equal(headers.Authorization, undefined);
      assert.equal(headers['User-Agent'], 'free-gst-billing-server/1.0');
    }

    const legacyKey = 'eyJhbGciOiJIUzI1NiJ9.test.signature';
    const legacyHeaders = await loadWithKey(legacyKey);
    assert.equal(legacyHeaders.length, 2);
    for (const headers of legacyHeaders) {
      assert.equal(headers.apikey, legacyKey);
      assert.equal(headers.Authorization, `Bearer ${legacyKey}`);
    }

    // Reject publishable key placed in SUPABASE_SERVICE_ROLE_KEY
    clearRbacCache();
    await assert.rejects(
      () => loadRbacUsers({
        env: {
          NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_wrong',
        },
      }, { force: true }),
      /not a publishable key/i,
    );

    // If companies returns 403 for service key, fallback reads companies.id via publicKey while rbac_users still uses secret key
    clearRbacCache();
    requests.length = 0;
    globalThis.fetch = async (url, options) => {
      requests.push({ url, headers: options.headers });
      if (String(url).includes('/rest/v1/companies') && options.headers.apikey === 'sb_secret_test-key') {
        return { ok: false, status: 403, text: async () => '{"message":"permission denied"}' };
      }
      if (String(url).includes('/rest/v1/companies')) {
        return { ok: true, status: 200, json: async () => [{ id: '43ccc032-041b-42fc-a22f-9faa265ec6f1' }] };
      }
      return { ok: true, status: 200, json: async () => [] };
    };
    await loadRbacUsers({
      env: {
        NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ok',
        SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test-key',
      },
    }, { force: true });
    assert.equal(requests.length, 3);
    assert.equal(requests[1].headers.apikey, 'sb_publishable_ok');
    assert.equal(requests[2].headers.apikey, 'sb_secret_test-key');
  } finally {
    globalThis.fetch = originalFetch;
    clearRbacCache();
  }
});
