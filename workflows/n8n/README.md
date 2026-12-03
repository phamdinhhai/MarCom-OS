# JOB-01 internal n8n workflow specification

The [inactive workflow export](provider-read-sync.json) schedules one completed UTC date and sends one job request to the internal worker. It uses n8n's Schedule Trigger and HTTP Request nodes. Runtime import and execution remain pending an approved private n8n instance and worker endpoint.

1. Import `provider-read-sync.json` with **Import from File** on the approved instance.
2. Set `MARCOM_WORKER_ORIGIN` to the approved internal worker origin without a trailing slash. Configure `MARCOM_SYNC_CONNECTION_ID`, `MARCOM_SYNC_RESOURCE` and `MARCOM_SYNC_PARTITION_KEY` for one approved scheduling target. The origin, connection ID and resource settings are configuration values.
3. Attach an n8n **Header Auth** credential to **Run scoped read job** using the worker deployment's approved authentication settings. Keep provider secrets and scoped database credentials server-side. Ensure the instance permits access to these non-secret environment variables in workflow expressions.
4. Verify a single scheduled request against a development connection. The default trigger is 12:00 UTC daily for the previous UTC date. Confirm the window against the provider account timezone and update the schedule for the approved target before activation.

The HTTP request targets `POST /internal/provider-jobs/run` with `connectionId`, `resource`, `partitionKey`, `windowStart`, `windowEnd` and a stable `idempotencyKey`. The worker resolves and enforces tenant and connection scope from authenticated server configuration. The worker owns retries, leases, continuation and checkpoint advancement. A scheduled HTTP request may outlast its client timeout. Inspect the existing job by its idempotency key before any manual replay.

## Job lifecycle

1. Schedule Trigger starts one approved connection, resource and partition over a bounded completed window.
2. Enqueue calls the scoped `marcom_private.enqueue_sync_job` function with server-owned tenant, connection, resource, partition, date window and stable idempotency key.
3. `claim_provider_job` claims the enqueued job ID in its configured partition. An empty result ends the run.
4. The deployed caller resolves a reader from the server-owned connection scope and vault reference. The implemented runner reads up to five commerce pages within the bounded window and advances the checkpoint only after the complete batch. Split an oversized window before replaying.
5. `finish_provider_sync` commits rows, checkpoint and success state in one fenced database transaction. A failed batch does not advance its checkpoint.
6. Rate-limit and transient failures respect `Retry-After` and use `replay_sync_job` with the ledger attempt cap. Permission and schema failures stop for review.

Use a separate `marcom_job_worker` login mapped to tenant, connection, resource and partition. Keep the workflow inactive until the instance, license and deployment credential are approved. Run `node --test workflows/n8n/provider-read-sync.test.js` to validate the export's inactive state, HTTP settings and absence of embedded credentials. The database test exercises contention, lease expiry, replay, rollback and checkpoint recovery. [Database evidence](../../docs/evidence/P0-003.md)
