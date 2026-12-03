# Scoped provider worker

`provider-jobs.js` is a bounded execution contract for the existing Postgres ledger. It does not schedule work and it does not resolve credentials. The caller supplies a dedicated database connection and a provider reader resolved from a server-side vault reference.

The worker enqueues and claims one connection/resource/partition, checks the asset scope, reads a bounded completed window, and commits rows, checkpoint and job status with `finish_provider_sync` in one transaction. Failure calls the fenced failure path without advancing a checkpoint. CSV uses its existing RPC and does not enter this provider writer.

The disposable integration command is:

```powershell
python -B scripts/local_dashboard.py --test
```

It creates a loopback-only database, runs provider fixture readers through the worker, checks replay idempotency, and removes the database afterward.
