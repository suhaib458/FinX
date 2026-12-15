import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
process.env.FINX_NO_LISTEN = 'true';
process.env.NODE_ENV = 'production';
process.env.FINX_ALLOW_LOCAL_AUTH_BYPASS = 'false';
delete process.env.FIREBASE_PROJECT_ID;
delete process.env.FIREBASE_CLIENT_EMAIL;
delete process.env.FIREBASE_PRIVATE_KEY;
const { default: app } = await import('../server');
test('API denies access without configured authentication', async () => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  try {
    const health = await fetch(base + '/api/health');
    assert.equal(health.status, 200);
    for (const path of ['/api/coach', '/api/parse-card', '/api/parse-statement', '/api/billing/create-checkout-session', '/api/rewards/award']) {
      const response = await fetch(base + path, {method:'POST',headers:{'content-type':'application/json'},body:'{}'});
      assert.ok([401,503].includes(response.status), path + ': ' + response.status);
    }
    assert.equal((await fetch(base + '/api/unknown')).status, 404);
  } finally { server.close(); }
});
