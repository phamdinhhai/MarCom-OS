# Connection acceptance

For each provider-method pair, acceptance requires the following executable path.

1. Select a supported method in the main product.
2. Validate application configuration without exposing secret values.
3. Authenticate through the provider or save an owner-managed vault reference.
4. Discover authorized assets.
5. Select an asset within the tenant scope.
6. Test the connection with a bounded read.
7. Persist only the encrypted credential or approved reference and connection metadata.
8. Run initial sync through the existing worker ledger and atomic persistence.
9. Verify pagination, retry, idempotency, replay and revocation behavior.
10. Show last verification, last sync, scopes and error state in the Connection Center.

Fixture evidence may satisfy local implementation and negative-path checks. `AUTHORIZED`, `LIVE_READ_VERIFIED` and `LIVE_SYNC_VERIFIED` require owner-approved provider assets and sanitized provider evidence.

