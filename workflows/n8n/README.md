# JOB-01 internal n8n workflow specification

Status: ready for an approved private n8n environment. This is a specification, not an imported workflow or running scheduler.

1. Schedule Trigger starts one approved connection, resource and partition over a bounded completed window.
2. Enqueue calls the scoped `marcom_private.enqueue_sync_job` function with server-owned tenant, connection, resource, partition, date window and stable idempotency key.
3. Claim calls `marcom_private.claim_sync_job` with the same dimensions and a bounded lease. An empty result ends the run.
4. The read worker resolves credentials from the connection vault reference, verifies the job attempt and dispatches the read adapter. It serializes provider cursors with their window and resource.
5. Canonical writes and `finish_sync_job(..., 'succeeded', ..., cursor, watermark)` stay in one worker-managed transaction. A failed batch does not advance its checkpoint.
6. Rate-limit and transient failures respect `Retry-After` and use `replay_sync_job` with the ledger attempt cap. Permission and schema failures stop for review.

Attach credentials through n8n credential references. Use a separate `marcom_job_worker` login mapped to tenant, connection, resource and partition. Keep the workflow disabled until the internal instance, n8n licensing and credentials are approved. The database test already exercises contention, lease expiry, replay, rollback and checkpoint recovery. [Evidence](../../docs/evidence/P0-002.md)
