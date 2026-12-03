# Local dashboard

This is the first local product vertical slice. It is a small Python HTTP server over the existing Supabase/PostgREST SQL reporting views. It includes Overview, Advertising, Commerce, Profitability, Integration Center, CSV preview/commit, Sync History and Organization Settings screens.

Run it from the workspace root.

```powershell
python -B apps/web/server.py --port 4173
```

The local vertical slice can be tested end-to-end with `python -B scripts/local_dashboard.py --test`. Test mode exits and removes its disposable containers after the assertions. For an interactive session, run `python -B scripts/local_dashboard.py --port 4173` and keep that terminal open. Open `http://127.0.0.1:4173` and choose **Open fixture workspace**. The disposable launcher supplies the synthetic fixture session.

Integration Center selects only tenant-scoped provisioned account or shop assets. Direct reads use the installed provider adapters and do not write sync jobs or provider evidence. Internal-pilot live profiles are server-side values in `MARCOM_PILOT_PROFILES`. A local admin revoke fences later reads and worker leases. See [the runbook](../../docs/engineering/RUNBOOK.md) and [P0-004 evidence](../../docs/evidence/P0-004.md).
