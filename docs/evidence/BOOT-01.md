# BOOT-01 evidence

Date: 2026-12-03
Environment: Windows PowerShell, `D:\AI-for-Enterprise\MarCom-OS`

## Inventory

- The working directory contains `AGENTS.md` and `docs/` only before this task.
- No `.git` directory, package manifest, application source, migration or test suite was present.
- Available tools included Node.js `v22.21.0`, npm `10.9.0`, Python `3.10.0`, Docker `29.3.1`, Supabase CLI `2.122.0`, pnpm `9.14.2`, native PostgreSQL `17.11`, and Git `2.48.1`. `git status --short --branch` reported that the directory was outside a Git repository.

## Reproducible checks

```text
Get-ChildItem -Force
rg --files --hidden -g '!.git/**'
node --version
npm.cmd --version
python --version
docker version --format '{{.Server.Version}}'
supabase.cmd --version
```

Observed output included the versions above. No application install or test command existed before BOOT-01, so no application test was claimed. The first executable slice is the Supabase migration and `supabase/tests/tenant_isolation.sql` added for DB-01.

## Decisions

- Preserve the proposed TypeScript/Supabase/n8n/Metabase baseline, with no framework added while no application repository is present.
- Add only a placeholder environment file and ignore rules. Values are placeholders and contain no credentials.
