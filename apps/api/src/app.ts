import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';

import { ApiError } from './errors.js';
import type {
  HistoryEntry,
  InventoryItem,
  HistoryQuery,
  ProductInput,
  ProductRecord,
  ProductUpdate,
  StockChangeResult,
  StockMovementInput,
} from './inventory/types.js';
export type { InventoryItem } from './inventory/types.js';

export interface MemberContext {
  id: string;
  organizationId: string;
  role: 'admin' | 'member';
}

export interface AppDependencies {
  verifyAccessToken(token: string): Promise<string | null>;
  findActiveMember(authUserId: string): Promise<MemberContext | null>;
  listInventory(
    organizationId: string,
    query: { q?: string; limit: number; offset: number },
  ): Promise<{ items: InventoryItem[]; total: number }>;
  findProduct(
    organizationId: string,
    productId: string,
    includeInactive?: boolean,
  ): Promise<ProductRecord | null>;
  createProduct(
    organizationId: string,
    input: ProductInput,
  ): Promise<ProductRecord>;
  updateProduct(
    organizationId: string,
    productId: string,
    input: ProductUpdate,
  ): Promise<ProductRecord | null>;
  archiveProduct(
    organizationId: string,
    productId: string,
    version: number,
  ): Promise<boolean>;
  changeStock(
    organizationId: string,
    actorId: string,
    idempotencyKey: string,
    input: StockMovementInput,
  ): Promise<StockChangeResult>;
  listHistory(
    organizationId: string,
    query: HistoryQuery,
  ): Promise<{ items: HistoryEntry[]; total: number }>;
}

declare module 'fastify' {
  interface FastifyRequest {
    member: MemberContext | null;
  }
}

const uuidSchema = {
  type: 'string',
  pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$',
} as const;

const productFields = {
  name: { type: 'string', minLength: 1, maxLength: 120 },
  sku: { anyOf: [{ type: 'string', maxLength: 80 }, { type: 'null' }] },
  description: {
    anyOf: [{ type: 'string', maxLength: 1000 }, { type: 'null' }],
  },
  location: {
    anyOf: [{ type: 'string', maxLength: 160 }, { type: 'null' }],
  },
  unit: { type: 'string', minLength: 1, maxLength: 40 },
  lowStockThreshold: { type: 'integer', minimum: 0, maximum: 2147483647 },
} as const;

const pagingFields = {
  limit: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
  offset: { type: 'integer', minimum: 0, default: 0 },
} as const;

function getMember(request: FastifyRequest): MemberContext {
  if (!request.member) {
    throw new Error('Protected route ran without an authenticated member.');
  }
  return request.member;
}

function availability(quantity: number, threshold: number) {
  if (quantity <= 0) {
    return 'out_of_stock';
  }
  return quantity <= threshold ? 'low_stock' : 'in_stock';
}

export function buildApp(dependencies: AppDependencies): FastifyInstance {
  const app = Fastify({ logger: true });

  app.decorateRequest('member', null);
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({
        code: error.code,
        message: error.message,
      });
    }

    if (
      typeof error === 'object' &&
      error !== null &&
      'validation' in error &&
      error.validation
    ) {
      return reply.code(400).send({
        code: 'invalid_request',
        message: 'The request did not match the expected format.',
      });
    }

    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '23505'
    ) {
      return reply.code(409).send({
        code: 'duplicate_value',
        message: 'A record with one of these values already exists.',
      });
    }

    request.log.error(error);
    return reply.code(500).send({
      code: 'internal_error',
      message: 'The request could not be completed.',
    });
  });

  const authenticate = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    const authorization = request.headers.authorization;
    const match = authorization?.match(/^Bearer\s+(\S+)$/i);
    if (!match) {
      return reply.code(401).send({
        code: 'unauthorized',
        message: 'A valid bearer token is required.',
      });
    }

    const authUserId = await dependencies.verifyAccessToken(match[1]);
    if (!authUserId) {
      return reply.code(401).send({
        code: 'unauthorized',
        message: 'The access token is invalid or expired.',
      });
    }

    const member = await dependencies.findActiveMember(authUserId);
    if (!member) {
      return reply.code(403).send({
        code: 'membership_required',
        message: 'An active StockWatch organization membership is required.',
      });
    }
    request.member = member;
  };

  const requireAdmin = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    if (getMember(request).role !== 'admin') {
      return reply.code(403).send({
        code: 'admin_required',
        message: 'Only StockWatch admins can modify inventory.',
      });
    }
  };

  app.get('/health', async () => ({ status: 'ok' }));

  app.get(
    '/me',
    { preHandler: authenticate },
    async (request) => getMember(request),
  );

  app.get<{
    Querystring: { q?: string; limit?: number; offset?: number };
  }>(
    '/inventory',
    {
      preHandler: authenticate,
      schema: {
        querystring: {
          type: 'object',
          properties: {
            q: { type: 'string', maxLength: 100 },
            ...pagingFields,
          },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const member = getMember(request);
      const limit = request.query.limit ?? 50;
      const offset = request.query.offset ?? 0;
      const result = await dependencies.listInventory(
        member.organizationId,
        { q: request.query.q, limit, offset },
      );

      return {
        items: result.items.map((item) => ({
          ...item,
          availability: availability(item.quantity, item.lowStockThreshold),
        })),
        page: { limit, offset, total: result.total },
      };
    },
  );

  app.get<{
    Params: { id: string };
  }>(
    '/products/:id',
    {
      preHandler: authenticate,
      schema: {
        params: {
          type: 'object',
          properties: { id: uuidSchema },
          required: ['id'],
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const member = getMember(request);
      const product = await dependencies.findProduct(
        member.organizationId,
        request.params.id,
      );
      if (!product) {
        throw new ApiError(404, 'product_not_found', 'Product was not found.');
      }
      return {
        ...product,
        availability: availability(product.quantity, product.lowStockThreshold),
      };
    },
  );

  app.post<{ Body: ProductInput }>(
    '/products',
    {
      preHandler: [authenticate, requireAdmin],
      schema: {
        body: {
          type: 'object',
          properties: productFields,
          required: ['name'],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const member = getMember(request);
      const product = await dependencies.createProduct(
        member.organizationId,
        request.body,
      );
      return reply.code(201).send(product);
    },
  );

  app.patch<{
    Params: { id: string };
    Body: ProductUpdate;
  }>(
    '/products/:id',
    {
      preHandler: [authenticate, requireAdmin],
      schema: {
        params: {
          type: 'object',
          properties: { id: uuidSchema },
          required: ['id'],
          additionalProperties: false,
        },
        body: {
          type: 'object',
          properties: {
            ...productFields,
            version: { type: 'integer', minimum: 0, maximum: 2147483647 },
          },
          required: ['version'],
          anyOf: [
            { required: ['name'] },
            { required: ['sku'] },
            { required: ['description'] },
            { required: ['location'] },
            { required: ['unit'] },
            { required: ['lowStockThreshold'] },
          ],
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const member = getMember(request);
      const product = await dependencies.updateProduct(
        member.organizationId,
        request.params.id,
        request.body,
      );
      if (!product) {
        throw new ApiError(404, 'product_not_found', 'Product was not found.');
      }
      return product;
    },
  );

  app.delete<{
    Params: { id: string };
    Body: { version: number };
  }>(
    '/products/:id',
    {
      preHandler: [authenticate, requireAdmin],
      schema: {
        params: {
          type: 'object',
          properties: { id: uuidSchema },
          required: ['id'],
          additionalProperties: false,
        },
        body: {
          type: 'object',
          properties: {
            version: { type: 'integer', minimum: 0, maximum: 2147483647 },
          },
          required: ['version'],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const member = getMember(request);
      const archived = await dependencies.archiveProduct(
        member.organizationId,
        request.params.id,
        request.body.version,
      );
      if (!archived) {
        throw new ApiError(404, 'product_not_found', 'Product was not found.');
      }
      return reply.code(204).send();
    },
  );

  app.post<{
    Body: StockMovementInput;
    Headers: { 'idempotency-key'?: string };
  }>(
    '/stock-transactions',
    {
      preHandler: [authenticate, requireAdmin],
      schema: {
        headers: {
          type: 'object',
          properties: {
            'idempotency-key': { type: 'string', minLength: 8, maxLength: 128 },
          },
          required: ['idempotency-key'],
        },
        body: {
          type: 'object',
          properties: {
            productId: uuidSchema,
            type: { type: 'string', enum: ['in', 'out'] },
            quantity: {
              type: 'integer',
              minimum: 1,
              maximum: 2147483647,
            },
            note: { type: 'string', maxLength: 1000 },
          },
          required: ['productId', 'type', 'quantity'],
          additionalProperties: false,
        },
      },
    },
    async (request, reply) => {
      const member = getMember(request);
      const idempotencyKey = request.headers['idempotency-key'];
      if (!idempotencyKey) {
        throw new ApiError(
          400,
          'idempotency_key_required',
          'An Idempotency-Key header is required.',
        );
      }
      const result = await dependencies.changeStock(
        member.organizationId,
        member.id,
        idempotencyKey,
        request.body,
      );
      return reply.code(result.replayed ? 200 : 201).send(result);
    },
  );

  app.get<{
    Querystring: {
      productId?: string;
      limit?: number;
      offset?: number;
    };
  }>(
    '/history',
    {
      preHandler: authenticate,
      schema: {
        querystring: {
          type: 'object',
          properties: {
            productId: uuidSchema,
            ...pagingFields,
          },
          additionalProperties: false,
        },
      },
    },
    async (request) => {
      const member = getMember(request);
      const limit = request.query.limit ?? 50;
      const offset = request.query.offset ?? 0;
      const result = await dependencies.listHistory(
        member.organizationId,
        {
          productId: request.query.productId,
          limit,
          offset,
        },
      );
      return {
        items: result.items,
        page: { limit, offset, total: result.total },
      };
    },
  );

  return app;
}
