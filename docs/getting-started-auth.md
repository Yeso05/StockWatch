# Getting started: accounts and organization membership

The mobile app uses Supabase Auth for email/password sessions. The StockWatch API verifies each access token and then checks for an active row in its own `users` table. A valid Supabase account alone does not grant access to inventory.

## Configure a Supabase project

1. Create a Supabase project and enable email/password sign-in.
2. In the project's Auth signing-key settings, use an asymmetric signing key (ES256 or RS256); the API validates signatures through the project's public JWKS endpoint.
3. Copy the project URL and publishable key (or legacy anon key) into `apps/mobile/.env`.
4. Set the same project URL as `SUPABASE_URL` in `apps/api/.env`.
5. Set `DATABASE_URL` to the PostgreSQL database that contains the StockWatch tables.
6. Apply migrations with `npm run db:migrate`.

The API uses the Supabase project's public JWKS endpoint to verify access tokens. It does not need a Supabase service-role key. Never place service-role credentials in the mobile app or commit secrets to the repository.

## Create the first admin

Create the first account in the Supabase dashboard under **Authentication → Users**. Copy its user UUID, then use the PostgreSQL SQL editor or a trusted database client to create an organization and membership:

```sql
INSERT INTO organizations (name)
VALUES ('Example team')
RETURNING id;
```

Use the returned organization ID and the Auth user's UUID:

```sql
INSERT INTO users (id, organization_id, name, email, role, active)
VALUES (
  '<supabase-auth-user-uuid>',
  '<organization-uuid>',
  'Team Admin',
  'admin@example.com',
  'admin',
  true
);
```

Create additional Auth users in Supabase and add each to the same organization with `role = 'member'`. Admins can manage products and stock; members can only view inventory and stock history. Roles and membership are enforced by the API, not by hiding controls in the app. An inactive or missing membership receives `403 membership_required`.

## Run locally

Copy the example files and provide local values:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/mobile/.env.example apps/mobile/.env
```

Run `npm run db:migrate`, start `npm run dev:api`, then start `npm run dev:mobile` in another terminal. For a physical device, set `EXPO_PUBLIC_API_URL` to an address reachable from the phone; `localhost` points to the phone itself.

This scaffold intentionally does not include public account registration or an admin user-management screen. Create/invite accounts through Supabase and provision their StockWatch membership through a trusted admin workflow until those features are implemented.
