# DB-01, JOB-01, CSV-01 and DATA-01 evidence

2026-12-03 · Windows PowerShell, Python 3.10, Docker 29.3.1. Test database PostgreSQL 17.12 from the pinned Supabase image in `scripts/test-db.ps1`. The script starts an isolated disposable database, checks each `psql` exit status and removes its container.

```powershell
& ./scripts/test-db.ps1
python scripts/csv_import.py ads tests/fixtures/csv/ads.csv --dry-run
python scripts/csv_import.py sales tests/fixtures/csv/sales.csv --dry-run
```

The SQL suite exited 0 and reported `PASS: 4 migrations, 3 SQL test files`. Both CLI dry-runs exited 2 to report quarantined rows. Ads accepted three rows and rejected two. Sales accepted five rows and rejected one. Dry-run reported zero changes.

| Task / gate | Observed evidence |
|---|---|
| DB-01 / partial T08 | Fresh migrations applied. Authenticated viewer saw its one active tenant and could not read vault references, promote roles or enqueue jobs. SQL rejected a cross-tenant connection reference. Anonymous read denied. |
| JOB-01 / ledger portion | Actual database worker login exercised idempotent enqueue, scoped per-partition lease, failed attempt and replay, stale attempt fencing, checkpoint on success, permission failure replay denial and revoked connection denial. n8n instance, scheduler integration and provider end-to-end retries are pending. |
| CSV-01 / T10 | Both CLI dry-runs reported rejected line numbers without source values. The SQL fixture used the real CSV parser output as input to the database RPC. First commit changed three ads and five order rows, replay changed zero. A viewer, another tenant connection and a mirrored sales store were denied. Persisted rows retained their CSV label. |
| DATA-01 / T07 | One paid order with refund and a cancelled order produced 470,000,000 VND net revenue, 100,000,000 VND ad spend, 4.7 MER and 80,000,000 VND contribution. Zero spend yielded undefined MER. Missing COGS and refund amounts produced unknowns. An unaligned USD snapshot did not combine with local-day revenue. A second tenant's SQL report returned no rows. |
| DEMO-01 / partial D5 | The fixture reconciliation above is the CSV-only SQL preview. Full private BI report and approved BI data access are blocked by BI-01. |

The HTTP commit path has not been exercised through a deployed Supabase gateway. Provider reads, n8n, BI access, T09 on provider credentials, T14 and deployment remain unverified.
