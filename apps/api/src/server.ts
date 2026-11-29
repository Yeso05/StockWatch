import 'dotenv/config';

import { buildApp } from './app.js';
import { createTokenVerifier } from './auth/token-verifier.js';
import {
  archiveProduct,
  changeStock,
  createProduct,
  findActiveMember,
  findProduct,
  listHistory,
  listInventory,
  updateProduct,
} from './inventory/repository.js';

const supabaseUrl = process.env.SUPABASE_URL;
if (!supabaseUrl) {
  throw new Error('SUPABASE_URL is required to validate user access tokens.');
}
const app = buildApp({
  verifyAccessToken: createTokenVerifier(supabaseUrl),
  findActiveMember,
  listInventory,
  findProduct,
  createProduct,
  updateProduct,
  archiveProduct,
  changeStock,
  listHistory,
});

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exitCode = 1;
}
