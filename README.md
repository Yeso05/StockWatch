# StockWatch

StockWatch is a team inventory availability app built around a server-authoritative stock ledger. The React Native client can browse cached data, while the API validates and commits inventory changes.

The current implementation includes Supabase email/password sign-in, organization-scoped inventory reads, admin-only product and stock management, transaction history, and a SQLite cache. Inventory and the latest 100 stock-history entries remain available offline, are labeled as cached, and show the last successful synchronization time. Expo Network triggers a shared refresh when connectivity returns, on app resume, and when screens are revisited; inventory and history are committed to SQLite together only after both API responses validate. Team members have read-only access. Stock operations require a live API response; offline changes are never presented as confirmed.

## Project layout

```text
apps/
  api/       Fastify API and PostgreSQL/Drizzle foundation
  mobile/    Expo + React Native application
docs/
  architecture/
    server-centric-architecture.md
```

## Prerequisites

- Node.js 22 or later
- npm
- PostgreSQL for database-backed API work
- Expo Go for basic mobile previews; native modules may require a development build as the app grows

## Getting started

Install workspace dependencies:

```sh
npm install
```

Configure local environment files. Use the same Supabase project for the mobile Auth client and API token verification. Set `DATABASE_URL` to a PostgreSQL connection for the StockWatch schema:

```sh
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/mobile/.env.example apps/mobile/.env
```

Set `SUPABASE_URL` and `DATABASE_URL` in `apps/api/.env`. Set `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and `EXPO_PUBLIC_API_URL` in `apps/mobile/.env`. The publishable/anon key is intended for client use; never put a Supabase `service_role` key in the mobile app.

Apply the initial database schema:

```sh
npm run db:migrate
```

Only run database migrations after configuring `DATABASE_URL` for the intended PostgreSQL database and reviewing the generated migration. Do not apply migrations against production without a backup and deployment plan.

Create a Supabase Auth account and assign it to an organization as described in [account setup](docs/getting-started-auth.md). The latest inventory migration is generated but has not been applied in this workspace.

Start the API:

```sh
npm run dev:api
```

The API health endpoint is available at `http://localhost:3000/health`.

Start the mobile app in a separate terminal:

```sh
npm run dev:mobile
```

Configure `EXPO_PUBLIC_API_URL` for the device or emulator you use. `localhost` on a physical phone refers to the phone itself, not the development computer.

## Useful commands

| Command | Purpose |
|---|---|
| `npm run dev:api` | Start the Fastify API in watch mode |
| `npm run dev:mobile` | Start Expo |
| `npm run typecheck` | Type-check all workspaces |
| `npm test` | Run API and mobile storage tests |
| `npm run lint` | Lint all workspaces |
| `npm run db:generate` | Generate a Drizzle migration from the API schema |
| `npm run db:migrate` | Apply generated migrations to the configured PostgreSQL database |
| `npm test --workspace @stockwatch/api` | Run protected inventory API tests |

## Architecture

See [the server-centric architecture plan](docs/architecture/server-centric-architecture.md) for the product goals, offline behavior, API outline, security model, and implementation roadmap.

The server is the authority for stock balances. Stock managers (`admin`) can create, edit, archive, and move stock; `member` accounts are read-only. Product updates use version checks, and stock movements use a database transaction, row locking, and an idempotency key. The mobile app caches inventory and history in SQLite, refreshes them from the API, and must never display an unconfirmed offline movement as committed stock.

## Implemented inventory API

- `GET /inventory`, `GET /products/:id`, `GET /history`, and `GET /me` require a valid Supabase access token and active organization membership.
- `POST /products`, `PATCH /products/:id`, `DELETE /products/:id`, and `POST /stock-transactions` additionally require the `admin` role. Delete archives products so stock history remains available.
- Product writes use optimistic version checks. Stock changes lock and update the product and append the ledger entry atomically; clients provide an `Idempotency-Key`.
- The API derives organization scope from the authenticated membership. Clients cannot select another organization.
- The mobile app detects connectivity changes, automatically refreshes inventory and the latest 100 history entries when online, and offers manual synchronization. Failed refreshes preserve the last valid SQLite snapshot; concurrent triggers share one in-flight request.
- Synchronization status is shown as Synced, Syncing, Offline, or Failed, with the last successful sync time. Search and availability filters work on cached inventory.

Database migrations are not applied automatically. The offline synchronization phase requires no schema migration. Database-backed migration compatibility, deployed API health, and multi-user behavior still need verification against a configured environment.
