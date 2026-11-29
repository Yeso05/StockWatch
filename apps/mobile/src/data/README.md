# Mobile data layer

Keep network access, local SQLite caching, and secure session storage behind this layer. Cached inventory is display data only; the server remains authoritative for stock balances and committed movements.

Pending submissions, if added, must remain distinct from server-confirmed transactions and reuse their idempotency key when retried.
