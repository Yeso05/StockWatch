# StockWatch – Plan 2: Server-Centric Online Architecture with Local Caching

## 1. Overview

Plan 2 uses a **server-centric architecture**. The central backend and PostgreSQL database are the authoritative sources of inventory balances, users, products, stock movements, and administrative operations. The mobile application maintains a local cache to make navigation, inventory browsing, and previously loaded information fast, but it does not independently establish authoritative stock balances while disconnected.

Compared with Plan 1 (Hybrid Offline-First), this architecture intentionally reduces offline write complexity and makes server-side validation, consistency, and administration more straightforward.

### Core principle

> The server owns inventory truth. The mobile app displays cached information when disconnected and submits inventory operations to the server when connectivity is available.

## 2. Goals and non-goals

### Goals
- Shared, centrally managed inventory across team members and devices.
- Reliable stock-in, stock-out, and adjustment operations.
- Server-validated balances and transaction history.
- Fast mobile UX through local caching.
- Consistent permissions, auditing, and reporting.
- Straightforward deployment, monitoring, and maintenance.

### Non-goals for this plan
- Fully independent offline inventory management.
- Offline operations being immediately treated as globally committed.
- Multi-location inventory in the initial release.
- Complex peer-to-peer device reconciliation.

## 3. Architecture

```mermaid
flowchart TD
    subgraph Mobile[StockWatch Mobile App]
        UI[React Native UI]
        Repo[Repository / Data Layer]
        Cache[(Local SQLite Cache)]
        Network[Connectivity Monitor]
        Sync[Sync Coordinator]
        UI --> Repo
        Repo --> Cache
        Repo --> APIClient[API Client]
        Network --> Sync
        Sync --> Repo
    end

    subgraph Backend[StockWatch Backend]
        API[API / Fastify]
        Auth[Authentication & Authorization]
        Products[Product & Inventory Service]
        Ledger[Stock Transaction Service]
        Reports[Report Service]
        Admin[Administration Service]
        Audit[Audit Service]
        Notify[Notification Service]
        API --> Auth
        API --> Products
        API --> Ledger
        API --> Reports
        API --> Admin
        Ledger --> Audit
        Ledger --> Notify
    end

    PG[(PostgreSQL)]
    Mobile -->|HTTPS / JSON| API
    Products --> PG
    Ledger --> PG
    Reports --> PG
    Admin --> PG
    Audit --> PG
```

### Components

| Component | Responsibility |
|---|---|
| React Native + TypeScript | Mobile screens, interaction, navigation, client-side validation |
| Local SQLite | Cache for products, categories, recent history, user/session context and last-known server state |
| API client | Authenticated requests, request validation feedback, pagination and retry policy |
| Fastify backend | API routing, validation, application logic, authorization and response contracts |
| PostgreSQL | Central inventory, transactions, members, organization data, configuration and audit records |
| Notification service | Push notifications for server-confirmed threshold changes |
| Report service | Filter, aggregate and generate report data, with export options |

## 4. Technology choices

| Layer | Proposed technology |
|---|---|
| Mobile | React Native + TypeScript |
| Local cache | SQLite |
| Secure credentials | Platform secure storage backed by Keychain / Android Keystore |
| API | REST over HTTPS |
| Backend | Node.js + TypeScript + Fastify |
| Database | PostgreSQL |
| ORM / query layer | Drizzle ORM |
| Authentication | Supabase Auth email/password sessions; Fastify validates asymmetric access-token signatures using the project's JWKS |
| Push | FCM (Android) and APNs (iOS), through an appropriate provider integration |
| Export | XLSX, PDF and DOCX generation libraries, selected and tested during implementation |

Supabase Auth is the selected identity provider for the initial implementation. Push notification providers remain to be evaluated.

## 5. Mobile application behavior

### Cache-first reads
- On launch, display cached inventory immediately if available.
- Refresh inventory and the latest 100 history entries from the server on launch/focus, app resume, and when connectivity returns.
- Commit the product and history snapshot in one SQLite transaction only after both API responses validate.
- Show Synced, Syncing, Offline, or Failed; identify cached data and show the last successful synchronization time.
- Local search, sorting and filtering can operate on cached records.
- Coalesce overlapping synchronization triggers into one request; time out/abort a stalled refresh and retain the prior cache on failure.

### Writes
- Normal inventory writes require a connection to the backend.
- Only an active organization `admin` (Stock Manager) can add, edit, archive products, or record stock movements. `member` accounts are read-only.
- A stock operation is submitted to the server and only marked **confirmed** after the server accepts and commits it.
- Stock requests use an idempotency key. If a request times out, the outcome may be unknown; do not imply success or blindly submit another movement.
- Offline stock writes are disabled in the current client. No pending offline movement is queued or presented as a committed stock balance.

### Suggested offline behavior

| Capability | Offline behavior |
|---|---|
| Browse cached inventory | Available |
| Search/filter cached products | Available |
| View the latest cached stock history | Available (latest 100 entries), with last-sync indicator |
| Stock addition/removal | Unavailable; no local stock movement is created |
| Stock adjustment | Not implemented |
| Invite/remove users | Unavailable |
| Change product or organization settings | Unavailable |
| History deletion | Unavailable |
| Generate reports from cached data | Possible, clearly marked as cache-based and potentially incomplete |

## 6. Inventory and transaction model

The transaction ledger is the durable record of stock movements. The server validates and commits each operation; the app should not directly overwrite the server balance with a client-provided quantity.

### Key tables

| Table | Important fields (illustrative) |
|---|---|
| Organizations | id, name, created_at, updated_at |
| Users | id, organization_id, name, email, role, status, created_at, updated_at |
| Products | id, organization_id, name, SKU, category_id, unit, description, location, low_stock_threshold, active, version, created_at, updated_at |
| Categories | id, organization_id, name, created_at, updated_at |
| Stock transactions | id, organization_id, product_id, type, quantity_delta, quantity_before, quantity_after, reason, note, actor_id, effective_at, created_at, idempotency_key |
| Devices / sessions | id, user_id, device metadata, enrollment/session state, created_at, last_seen_at |
| Audit logs | id, organization_id, actor_id, action, entity_type, entity_id, details, created_at |
| Notifications | id, organization_id, recipient_id, type, payload, created_at, delivered_at, status |

### Stock movement types
- `IN`: positive quantity change.
- `OUT`: negative quantity change.
- `ADJUSTMENT`: signed correction accompanied by a reason.

Transactions should capture actor, timestamp, product, movement, resulting balance, and relevant note/reason. The server records authoritative transaction details.

## 7. Server-side transaction processing

A stock operation follows a validated server transaction:

1. Authenticate the user and validate organization membership.
2. Verify permissions and product status.
3. Validate the payload and idempotency key.
4. Lock or otherwise serialize the affected inventory record to prevent concurrent balance updates from racing.
5. Read the authoritative balance.
6. Validate the operation against inventory rules (including whether negative inventory is permitted).
7. Apply the movement and persist the transaction ledger entry atomically.
8. Recalculate/update the balance representation consistently.
9. Write an audit event as required.
10. Commit the database transaction.
11. Return the committed movement and authoritative resulting balance.
12. Update the client cache from the confirmed response.

The transaction ledger and balance update must commit or roll back together. Implementation should use an explicit concurrency strategy (e.g. row locking or optimistic version checks) and test it under concurrent requests.

## 8. Offline requests and retries

The current mobile app does not implement an offline stock submission queue; inventory is read-only while offline. If a queue is added later, it must distinguish **draft/pending requests** from committed stock transactions.

### Request lifecycle

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Pending: Save request locally
    Pending --> Submitted: Connectivity restored
    Submitted --> Confirmed: Server commits
    Submitted --> Rejected: Server validation fails
    Submitted --> Unknown: Timeout / uncertain outcome
    Unknown --> Submitted: Retry same idempotency key
    Rejected --> Draft: User edits / resolves
    Confirmed --> [*]
```

### Rules
- Queue requests with unique idempotency keys.
- Retry with the same key when outcome is uncertain.
- Never display a pending operation as confirmed.
- Revalidate balance and permissions on the server when submitted.
- If multiple pending removals exceed the available stock when eventually processed, reject or flag them according to the defined policy; do not quietly rewrite them.
- Preserve rejected requests and explain the reason to the user.
- Queue operations should not be silently lost on logout, app reinstall, or cache refresh. Define ownership, retention, and sign-out behavior.

## 9. Concurrent stock operations

The backend is the arbitration point for concurrent operations.

Example: confirmed balance is 20. Two users submit removal requests, one for 8 and one for 6.

- The server processes the operations using the chosen locking/version strategy.
- If negative stock is prohibited, each operation is validated against the balance at its processing point.
- Both may succeed, leaving 6, if processed in a valid sequence.
- If another operation makes the second request invalid, the server rejects it with a clear result.
- Each successful operation receives a unique ledger entry and authoritative before/after balance.

If a pending-request queue is added later, requests are not guaranteed to succeed simply because they were valid when drafted.

## 10. Authentication, roles and access control

### Roles

| Capability | Admin | Member |
|---|---:|---:|
| View inventory | Yes | Yes |
| Search and view product details | Yes | Yes |
| Record stock movements | Yes | No |
| Add/edit/archive products | Yes | No |
| Set low-stock thresholds | Yes | No |
| Invite/remove members | Yes | No |
| View transaction history | Yes | Yes |
| Delete historical records | Yes | No |
| View audit logs | Yes | No (initial policy) |

Authorization is enforced by the API for every sensitive operation. The mobile role-based controls are only a UX layer. The API resolves organization scope from the authenticated user's active membership; organization IDs supplied by clients are not used to select inventory.

### Authentication behavior
- Initial login requires connectivity.
- Secure credentials/session tokens stored using platform-secure storage.
- Initial implementation uses Supabase Auth for email/password sign-in; API authorization additionally requires an active StockWatch membership row keyed by the Supabase Auth user ID.
- Refresh and revocation handled server-side.
- Cached app access may be available offline, but cached permissions cannot reflect revocations until connectivity returns.
- Sensitive administrative operations require an active server session.
- Sign-out clears the user-specific SQLite cache. A future pending-request queue would need its own ownership and sign-out policy.

## 11. Reports

### Filters
- From/to date range.
- Product, category, member, movement type.
- Presets: Today, last 7 days, last 30 days, this month.
- Custom date picker.

### Export formats
- Excel (`.xlsx`)
- PDF (`.pdf`)
- Word (`.docx`)

### Report contents
- Report title and period.
- Opening balance, movements and closing balance for the selected period (where supported by the data model).
- Stock-in and stock-out totals.
- Adjustments and reasons.
- Product, SKU, member, date, note and transaction details.
- Low-stock/out-of-stock summary where relevant.

### Generation strategy
- Server-generated reports for authoritative data and large datasets.
- Client-side export from cache may be offered for offline use, but must display a warning that it may not represent the latest server state.
- Use explicit report filters and validate the selected date range.

## 12. Low-stock notifications

- Calculate the authoritative balance after a committed movement.
- Compare against product threshold.
- Generate alerts on meaningful state transitions rather than every movement while the product remains below threshold.
- Notification delivery is asynchronous and should not block the stock transaction.
- Track notification status and retry delivery failures as appropriate.

| Transition | Notification |
|---|---|
| In stock → low stock | Low-stock alert |
| In stock → out of stock | Out-of-stock alert |
| Low stock → out of stock | Out-of-stock alert |
| Low stock → in stock | No low-stock alert |
| Out of stock → replenished | Replenishment state; optionally notify |
| Still low stock after another movement | Avoid repetitive alerts by default |

## 13. History retention

History deletion is not implemented. Product deletion in the current API is a soft archive (`active = false`) and preserves ledger rows; it does not change stock balance. Any future history-retention operation must preserve audit accountability.

### Future workflow if retention is required
1. Admin selects a date range.
2. Server previews the affected records and count.
3. UI clearly presents the scope and consequences.
4. Admin confirms or cancels.
5. Server validates permission and executes the operation.
6. Audit log records the actor, time, range, affected count and operation.
7. Cache invalidation/refresh ensures deleted entries do not reappear.

## 14. API outline

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/login` | Authenticate |
| POST | `/auth/refresh` | Refresh session |
| POST | `/devices/register` | Register/enroll device |
| GET | `/inventory` | Fetch inventory with filters and pagination |
| GET | `/me` | Resolve the authenticated member and role |
| GET | `/products/:id` | Product details |
| POST | `/products` | Create product (admin only) |
| PATCH | `/products/:id` | Update product (admin only; version checked) |
| DELETE | `/products/:id` | Archive product (admin only; version checked) |
| POST | `/stock-transactions` | Submit a movement (idempotency key required) |
| GET | `/history` | Query transaction history |
| GET | `/reports` | Query report data |
| POST | `/reports/export` | Generate requested export (if server export is chosen) |
| POST | `/history/deletion-preview` | Preview deletion scope |
| POST | `/history/delete` | Perform approved deletion |
| GET | `/members` | List organization members |
| POST | `/members/invite` | Invite member |
| PATCH | `/members/:id` | Update member status/role |
| GET | `/audit-logs` | Admin audit history |
| GET | `/health` | Service health check |

API contracts, error codes, pagination, validation, versioning and authorization requirements should be documented before implementation.

## 15. User experience and connectivity states

The app should make the connection state and data freshness understandable.

| State | UI behavior |
|---|---|
| Synced | Show latest server-confirmed data and last successful sync time |
| Syncing | Keep cached content visible until the complete server snapshot is validated and committed |
| Offline | Show cached inventory/history and last successful sync time; disable server-dependent actions |
| Failed | Keep cached snapshot unchanged, show failure, and allow retry/manual refresh |
| Pending request | Show request as pending, not committed |
| Request rejected | Explain why and provide next action |
| Request outcome uncertain | Preserve request and safely retry/check status |
| Cache stale | Show last-refresh timestamp and a refresh affordance |

## 16. Implementation roadmap

1. **Foundation** – React Native project, TypeScript, navigation, SQLite cache, Fastify API, PostgreSQL/Drizzle schema and migrations. (Scaffolded.)
2. **Authentication and browsing** – Supabase sign-in, protected inventory reads, product cache, search and availability filters. (Implemented.)
3. **Inventory operations** – admin-only product CRUD/archive, stock IN/OUT, idempotency, transactional ledger, stock history and server-confirmed balance display. (Implemented; API and mobile flows wired.)
4. **Organization and concurrency safeguards** – API derives tenant scope from active membership, checks roles, locks stock rows, and uses product versions for stale-write rejection. (Implemented; verify with configured PostgreSQL and multiple accounts before release.)
5. **Offline synchronization** – connectivity monitoring, automatic refresh on reconnect/resume/focus, manual sync, single-flight requests, timeout handling, atomic product/history cache replacement, and status/last-sync UI. (Implemented; history cache holds the latest 100 entries.)
6. **Deployment verification** – review and apply generated migrations only after configuring the target database; verify migration against existing data, API health, and multi-user behavior. (Pending environment access.)
7. **Connectivity handling** – offline read-only behavior; no pending-write queue is implemented.
8. **Notifications** – threshold transitions, notification service, push integration.
9. **Reports** – filters, report data, Excel/PDF/DOCX generation and cache-based offline report policy.
10. **Administration and retention** – member management, history deletion preview/confirmation and audit safeguards. (Pending; product archive exists.)
11. **Hardening** – security, concurrent operations, failure recovery, cache corruption, performance, backup/restore and release testing.

## 17. Acceptance tests

- Initial login and inventory download populate the cache.
- Previously cached inventory is visible when offline.
- Cache refresh updates the app without breaking navigation or search.
- Cached inventory and recent history remain viewable offline and are identified as cached.
- Reconnect, app resume, and manual refresh synchronize inventory and history; overlapping triggers share one request.
- A failed/invalid history or inventory response leaves both cached datasets and the last successful sync timestamp unchanged.
- Sync status and last successful synchronization time accurately reflect the latest outcome.
- Offline stock operations cannot be presented as server-confirmed.
- Idempotency keys prevent duplicate stock movements when a request is retried.
- Concurrent requests are processed without lost updates.
- Invalid stock operations are rejected according to policy.
- Server authorization rejects member writes, and organization isolation prevents cross-tenant access.
- Product edits with stale versions are rejected.
- Admin product archive preserves stock history.
- All active team members can view stock history.
- Threshold transitions generate appropriate notifications.
- Reports use authoritative server data when online and identify cached/incomplete data when offline.
- History deletion preview, confirmation, execution and audit safeguards remain future work.
- If an offline request queue is added, verify request ownership, persistence and logout behavior.

## 18. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Internet outage blocks stock confirmation | Read cached data; disable server-dependent writes and never create local stock movements |
| Cache appears current when it is stale | Display last-refresh timestamp and data freshness state |
| Duplicate request after timeout | Idempotency keys and request-status resolution |
| Concurrent updates cause lost balance changes | Database locking or optimistic concurrency; atomic transaction ledger/balance updates |
| Future pending offline request becomes invalid | Revalidate on server; preserve rejection and explain it |
| Server outage | Monitoring, backups, recovery procedures, retry strategy and clear app state |
| Permission changes while device offline | Server enforcement on next online action; disclose cache limitation |
| Cache contains sensitive information | Minimize cached data, encryption where appropriate, secure session storage and sign-out policy |
| Report is incomplete when offline | Mark cache-based exports and provide last-refresh metadata |
| History deletion damages accountability | Define retention semantics, safeguards and audit-preserving strategy before release |

## 19. Plan 1 vs Plan 2

| Dimension | Plan 1: Hybrid Offline-First | Plan 2: Server-Centric + Cache |
|---|---|---|
| Server authority | Server ledger authoritative; clients can create offline movements | Server is the authoritative processor of inventory movements |
| Offline inventory browsing | Yes | Yes, cached |
| Offline stock operations | Supported locally, later reconciled | Read-only; no pending-write queue |
| Offline usability | High | Moderate, mainly read-only |
| Conflict/reconciliation complexity | High | Lower; server arbitrates submissions |
| Consistency | Eventually consistent across devices | Server-confirmed consistency for writes |
| Implementation complexity | Higher | Lower to moderate |
| Internet dependence | Lower for day-to-day stock operations | Higher for confirmed stock operations |
| Suitable context | Teams frequently operating without connectivity | Teams with reliable connectivity and a preference for simple consistency |

## 20. Recommendation considerations

Plan 2 is easier to reason about, test and maintain because it avoids independently committed offline stock movements and complex reconciliation. Its trade-off is operational dependence on connectivity for confirmed inventory writes.

Choose Plan 2 if:
- Inventory teams usually have reliable connectivity.
- Server-confirmed operations and simpler consistency are more important than full offline operation.
- The first release needs to minimize synchronization complexity.

Choose Plan 1 if:
- Users routinely work in connectivity-poor environments.
- Offline stock operations are a core product requirement rather than a convenience.
- The team is prepared to build and test reconciliation, conflict handling and device-level pending operations carefully.

Neither plan should be selected solely because offline capability sounds attractive. Validate the actual operating environment before committing to the architecture.
