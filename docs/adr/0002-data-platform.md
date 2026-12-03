# ADR-0002 — Minimal data platform
Date: 2026-12-03. Status: Proposed.

Decision: Supabase/Postgres for canonical data, internal n8n scheduler + durable ledger, private Metabase initially; use existing equivalent if already deployed. SQL views first, dbt later; Next.js only minimal product UI after pilot. Airbyte/Nango optional if existing approved deployment reduces time. Consequences: simple operations; BI sharing requires tenant safety and license review. No ClickHouse/Airflow/CDP initially. Revisit at proven scale or specific feature demand. Gate: migration, tenant isolation, reconciliation, backup/restore.
