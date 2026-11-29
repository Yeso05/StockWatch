import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';

import { exportJWK, generateKeyPair, SignJWT } from 'jose';

import { createTokenVerifier } from './token-verifier.js';

test('verifies Supabase access-token signature and required claims from JWKS', async () => {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const publicJwk = await exportJWK(publicKey);
  const server = createServer((request, response) => {
    if (request.url !== '/auth/v1/.well-known/jwks.json') {
      response.writeHead(404).end();
      return;
    }

    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        keys: [{ ...publicJwk, kid: 'test-key', alg: 'ES256', use: 'sig' }],
      }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const projectUrl = `http://127.0.0.1:${address.port}`;

  try {
    const token = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setSubject('ddc4c6cf-8140-4ed1-95d2-8b2df83ba021')
      .setIssuer(`${projectUrl}/auth/v1`)
      .setAudience('authenticated')
      .setExpirationTime('2m')
      .sign(privateKey);

    const verify = createTokenVerifier(projectUrl);
    assert.equal(
      await verify(token),
      'ddc4c6cf-8140-4ed1-95d2-8b2df83ba021',
    );

    const wrongAudience = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
      .setSubject('ddc4c6cf-8140-4ed1-95d2-8b2df83ba021')
      .setIssuer(`${projectUrl}/auth/v1`)
      .setAudience('anonymous')
      .setExpirationTime('2m')
      .sign(privateKey);
    assert.equal(await verify(wrongAudience), null);
    assert.equal(await verify('not.a.jwt'), null);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('requires HTTPS for non-local Supabase projects', () => {
  assert.throws(
    () => createTokenVerifier('http://supabase.example.com'),
    /must use HTTPS/,
  );
});
