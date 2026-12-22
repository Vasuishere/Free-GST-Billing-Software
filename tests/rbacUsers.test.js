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
    }

    const legacyKey = 'eyJhbGciOiJIUzI1NiJ9.test.signature';
    const legacyHeaders = await loadWithKey(legacyKey);
    assert.equal(legacyHeaders.length, 2);
    for (const headers of legacyHeaders) {
      assert.equal(headers.apikey, legacyKey);
      assert.equal(headers.Authorization, `Bearer ${legacyKey}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    clearRbacCache();
  }
});
