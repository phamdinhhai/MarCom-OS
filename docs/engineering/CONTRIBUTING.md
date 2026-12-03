# Engineering workflow

- Small PR per task ID; branch conventions `feat/ADS-01-...`, `fix/DATA-01-...` if compatible with repo. No destructive changes to unrelated files. Inspect git diff before editing.
- Adopt upstream package or independently runnable component first. Avoid vendoring unless needed and approved. Pin versions/commits; provenance, NOTICE, dependency audit.
- Keep provider adapter thin, pure mapping functions testable; avoid embedding business rules in n8n nodes or dashboard. Use typed contracts and schema validation. Do not expose provider credentials via client.
- Use existing package manager, lint and test tools; do not introduce competing frameworks. Migration files forward-safe; test fresh DB and upgrade path. Fixtures synthetic/redacted.
- PR checklist: task ID, scope, reused repo/pin/license, test commands/results, security/tenant impact, migration impact, rollback, docs updated, remaining blockers.
- Updating roadmap/task status is part of the task. New features go into backlog unless explicitly authorized. ADR for cross-cutting changes; owner approval for changes to scope, license or write policy.
