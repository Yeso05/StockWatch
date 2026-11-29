import { createRemoteJWKSet, errors, jwtVerify } from 'jose';

const invalidTokenCodes = new Set([
  'ERR_JOSE_ALG_NOT_ALLOWED',
  'ERR_JWS_INVALID',
  'ERR_JWS_SIGNATURE_VERIFICATION_FAILED',
  'ERR_JWT_CLAIM_VALIDATION_FAILED',
  'ERR_JWT_EXPIRED',
  'ERR_JWT_INVALID',
]);

export function createTokenVerifier(supabaseUrl: string) {
  const projectUrl = new URL(supabaseUrl);
  if (
    projectUrl.protocol !== 'https:' &&
    !(projectUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(projectUrl.hostname))
  ) {
    throw new Error('SUPABASE_URL must use HTTPS except for localhost development.');
  }

  const issuer = new URL('/auth/v1', projectUrl).toString();
  const jwks = createRemoteJWKSet(
    new URL('/auth/v1/.well-known/jwks.json', projectUrl),
  );

  return async (token: string): Promise<string | null> => {
    try {
      const { payload } = await jwtVerify(token, jwks, {
        issuer,
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256'],
      });

      return typeof payload.sub === 'string' ? payload.sub : null;
    } catch (error) {
      if (error instanceof errors.JOSEError && invalidTokenCodes.has(error.code)) {
        return null;
      }

      throw error;
    }
  };
}
